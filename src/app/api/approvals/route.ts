import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";

export async function GET(req: Request) {
  const authRes = await requirePermission("approvals", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status") || "ALL";

  const where: any = { organizationId: ctx.organizationId };
  if (status !== "ALL") where.status = status;

  const [requests, logs] = await Promise.all([
    prisma.approvalRequest.findMany({
      where,
      include: { events: { orderBy: { createdAt: "desc" } } },
      orderBy: [{ requestedAt: "desc" }],
      take: 100,
    }),
    prisma.auditLog.findMany({
      where: { organizationId: ctx.organizationId },
      include: { actor: { select: { name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  return NextResponse.json({ requests, logs });
}
