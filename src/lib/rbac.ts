import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { NextResponse } from "next/server";

export const PERMISSION_MODULES = [
  "dashboard",
  "customers",
  "suppliers",
  "products",
  "shipments",
  "shipment_costing",
  "inventory",
  "batches",
  "purchases",
  "goods_receipts",
  "sales",
  "memos",
  "accounts",
  "dues",
  "reconciliation",
  "expenses",
  "profit_loss",
  "capital",
  "employees",
  "reports",
  "users",
  "approvals",
  "settings",
] as const;

export const PERMISSION_ACTIONS = [
  "view",
  "create",
  "edit",
  "approve",
  "reject",
  "export",
  "reverse",
  "manage_permissions",
] as const;

export type PermissionModule = (typeof PERMISSION_MODULES)[number];
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  storeId: string;
  roles: string[];
  permissions: string[];
  isOwnerOrAdmin: boolean;
}

const OWNER_ROLE_NAMES = new Set([
  "Owner / Admin",
  "Owner / Partner",
  "Owner",
  "Admin",
  "Super Admin",
]);

export function checkPermissionInSession(
  ctx: { roles?: string[]; permissions?: string[]; isOwnerOrAdmin?: boolean },
  module: string,
  action: PermissionAction
): boolean {
  if (ctx.isOwnerOrAdmin) return true;
  if (ctx.roles?.some((r) => OWNER_ROLE_NAMES.has(r))) return true;
  const code = `${module}.${action}`;
  const wildcardModule = `${module}.*`;
  return (
    ctx.permissions?.includes(code) ||
    ctx.permissions?.includes(wildcardModule) ||
    ctx.permissions?.includes("*") ||
    false
  );
}

/**
 * Resolves fresh user session + organization + active store + DB roles/permissions.
 * Never trusts stale JWT permissions alone for sensitive permission boundaries.
 */
export async function getAuthContext(): Promise<AuthContext | null> {
  const session = await auth();
  if (!session?.user?.id) return null;

  const user = await prisma.user.findFirst({
    where: { id: session.user.id, isActive: true },
    include: {
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: {
                include: { permission: true },
              },
            },
          },
        },
      },
      userStores: true,
    },
  });

  if (!user) return null;

  let storeId =
    (session.user as any).storeId || user.userStores[0]?.storeId || null;

  if (!storeId) {
    const defaultStore = await prisma.store.findFirst({
      where: { organizationId: user.organizationId, isActive: true },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    storeId = defaultStore?.id || "";
  }

  const roles = user.userRoles.map((ur) => ur.role.name);
  const permissions = Array.from(
    new Set(
      user.userRoles.flatMap((ur) =>
        ur.role.rolePermissions.map((rp) => rp.permission.code)
      )
    )
  );
  const isOwnerOrAdmin = roles.some((r) => OWNER_ROLE_NAMES.has(r));

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    organizationId: user.organizationId,
    storeId,
    roles,
    permissions,
    isOwnerOrAdmin,
  };
}

/**
 * Server-side route guard for API endpoints.
 */
export async function requirePermission(
  module: string,
  action: PermissionAction
): Promise<
  | { ok: true; ctx: AuthContext }
  | { ok: false; response: NextResponse }
> {
  const ctx = await getAuthContext();
  if (!ctx) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  if (!checkPermissionInSession(ctx, module, action)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Forbidden: Missing permission "${module}.${action}"`,
          requiredPermission: `${module}.${action}`,
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true, ctx };
}

/**
 * Ensures all 8 permission actions exist across all modules in the database.
 * Safe to invoke idempotently from Settings / Users & Roles.
 */
export async function ensurePermissionsSeeded() {
  const codes: { code: string; module: string; description: string }[] = [];
  for (const mod of PERMISSION_MODULES) {
    for (const act of PERMISSION_ACTIONS) {
      codes.push({
        code: `${mod}.${act}`,
        module: mod,
        description: `Allow ${act.replace("_", " ")} on ${mod.replace("_", " ")}`,
      });
    }
  }

  await prisma.permission.createMany({
    data: codes,
    skipDuplicates: true,
  });

  return prisma.permission.findMany({
    orderBy: [{ module: "asc" }, { code: "asc" }],
  });
}
