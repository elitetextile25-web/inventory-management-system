import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";

export async function GET() {
  const authRes = await requirePermission("settings", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  let org = ctx.organizationId
    ? await prisma.organization.findUnique({ where: { id: ctx.organizationId } })
    : null;
  if (!org) {
    org = await prisma.organization.findFirst();
  }
  return NextResponse.json(org || {});
}

export async function PUT(req: NextRequest) {
  const authRes = await requirePermission("settings", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const orgId = ctx.organizationId;
  if (!orgId) return NextResponse.json({ error: "No organization found" }, { status: 404 });

  const body = await req.json();
  const data: any = {};
  if (body.name !== undefined) data.name = body.name;
  if (body.address !== undefined) data.address = body.address;
  if (body.phone !== undefined) data.phone = body.phone;
  if (body.email !== undefined) data.email = body.email;
  if (body.website !== undefined) data.website = body.website;
  if (body.taxNumber !== undefined) data.taxNumber = body.taxNumber;
  if (body.timezone !== undefined) data.timezone = body.timezone;
  if (body.allowNegativeStock !== undefined) data.allowNegativeStock = Boolean(body.allowNegativeStock);
  if (body.requireGrnApproval !== undefined) data.requireGrnApproval = Boolean(body.requireGrnApproval);
  if (body.requireAdjustmentApproval !== undefined) data.requireAdjustmentApproval = Boolean(body.requireAdjustmentApproval);
  if (body.defaultCostAllocationBasis !== undefined) data.defaultCostAllocationBasis = body.defaultCostAllocationBasis;
  if (body.defaultBatchPolicy !== undefined) data.defaultBatchPolicy = body.defaultBatchPolicy;

  const org = await prisma.organization.update({
    where: { id: orgId },
    data,
  });

  await logAudit({
    organizationId: orgId,
    storeId: ctx.storeId,
    actorId: ctx.userId,
    action: "ORGANIZATION_SETTINGS_UPDATED",
    entityType: "ORGANIZATION",
    entityId: orgId,
    newValues: data,
  });

  return NextResponse.json(org);
}
