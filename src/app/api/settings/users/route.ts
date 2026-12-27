import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ensurePermissionsSeeded, requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import bcrypt from "bcryptjs";

export async function GET() {
  const authRes = await requirePermission("users", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const [users, roles, permissions] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId: ctx.organizationId },
      include: { userRoles: { include: { role: true } }, userStores: { include: { store: true } } },
      orderBy: { createdAt: "desc" },
    }),
    prisma.role.findMany({
      where: { organizationId: ctx.organizationId },
      include: { rolePermissions: { include: { permission: true } } },
      orderBy: { name: "asc" },
    }),
    ensurePermissionsSeeded(),
  ]);

  const sanitizedUsers = users.map(({ passwordHash: _, ...safeUser }) => safeUser);
  return NextResponse.json({ users: sanitizedUsers, roles, permissions });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const action = body.action;

  const permNeeded =
    action === "CREATE_ROLE" || action === "UPDATE_ROLE_PERMISSIONS" || action === "ASSIGN_ROLE"
      ? "manage_permissions"
      : action === "CREATE_USER"
      ? "create"
      : "edit";

  const authRes = await requirePermission("users", permNeeded);
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  if (action === "CREATE_USER") {
    const { name, email, password, roleIds, storeIds } = body;
    if (!name || !email || !password) {
      return NextResponse.json({ error: "Name, email and password are required" }, { status: 400 });
    }

    const existing = await prisma.user.findFirst({ where: { organizationId: ctx.organizationId, email } });
    if (existing) return NextResponse.json({ error: "User with this email already exists" }, { status: 409 });

    // Least privilege default: assign lowest-privilege Staff role if none provided, NEVER auto-assign Owner
    let assignedRoleIds: string[] = Array.isArray(roleIds) ? roleIds : [];
    if (assignedRoleIds.length === 0) {
      const staffRole = await prisma.role.findFirst({
        where: {
          organizationId: ctx.organizationId,
          name: { in: ["Staff", "Cashier", "Accountant"] },
        },
      });
      if (staffRole) assignedRoleIds = [staffRole.id];
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: {
        organizationId: ctx.organizationId,
        name,
        email,
        passwordHash,
        userRoles: assignedRoleIds.length
          ? { create: assignedRoleIds.map((roleId) => ({ roleId })) }
          : undefined,
        userStores: storeIds?.length
          ? { create: storeIds.map((storeId: string) => ({ storeId })) }
          : ctx.storeId
          ? { create: [{ storeId: ctx.storeId }] }
          : undefined,
      },
    });

    await logAudit({
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorId: ctx.userId,
      action: "USER_CREATED",
      entityType: "USER",
      entityId: user.id,
      newValues: { name: user.name, email: user.email, roleIds: assignedRoleIds },
    });

    const { passwordHash: _, ...safeUser } = user;
    return NextResponse.json(safeUser, { status: 201 });
  }

  if (action === "TOGGLE_ACTIVE") {
    const target = await prisma.user.findFirst({
      where: { id: body.userId, organizationId: ctx.organizationId },
    });
    if (!target) {
      return NextResponse.json({ error: "User not found in your organization" }, { status: 404 });
    }

    const user = await prisma.user.update({
      where: { id: body.userId },
      data: { isActive: Boolean(body.isActive) },
    });

    await logAudit({
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorId: ctx.userId,
      action: "USER_STATUS_CHANGED",
      entityType: "USER",
      entityId: user.id,
      newValues: { isActive: user.isActive },
    });

    const { passwordHash: _, ...safeUser } = user;
    return NextResponse.json(safeUser);
  }

  if (action === "ASSIGN_ROLE") {
    const target = await prisma.user.findFirst({
      where: { id: body.userId, organizationId: ctx.organizationId },
    });
    if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

    const roleIds: string[] = Array.isArray(body.roleIds) ? body.roleIds : [];
    await prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { userId: target.id } });
      if (roleIds.length > 0) {
        await tx.userRole.createMany({
          data: roleIds.map((roleId) => ({ userId: target.id, roleId })),
        });
      }
      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "USER_ROLES_UPDATED",
          entityType: "USER",
          entityId: target.id,
          newValues: { roleIds },
        },
        tx
      );
    });
    return NextResponse.json({ success: true });
  }

  if (action === "CREATE_ROLE") {
    const { name, description, permissionIds } = body;
    if (!name?.trim()) return NextResponse.json({ error: "Role name is required" }, { status: 400 });

    const role = await prisma.role.create({
      data: {
        organizationId: ctx.organizationId,
        name: name.trim(),
        description: description?.trim() || null,
        isSystem: false,
        rolePermissions: Array.isArray(permissionIds) && permissionIds.length
          ? { create: permissionIds.map((permissionId: string) => ({ permissionId })) }
          : undefined,
      },
    });

    await logAudit({
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorId: ctx.userId,
      action: "ROLE_CREATED",
      entityType: "ROLE",
      entityId: role.id,
      newValues: { name: role.name },
    });

    return NextResponse.json(role, { status: 201 });
  }

  if (action === "UPDATE_ROLE_PERMISSIONS") {
    const role = await prisma.role.findFirst({
      where: { id: body.roleId, organizationId: ctx.organizationId },
    });
    if (!role) return NextResponse.json({ error: "Role not found" }, { status: 404 });

    const permissionIds: string[] = Array.isArray(body.permissionIds) ? body.permissionIds : [];
    await prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({ roleId: role.id, permissionId })),
        });
      }
      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "ROLE_PERMISSIONS_UPDATED",
          entityType: "ROLE",
          entityId: role.id,
          newValues: { roleName: role.name, permissionsCount: permissionIds.length },
        },
        tx
      );
    });
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
