import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { confirmGoodsReceiptTx } from "@/lib/posting";
import { logAudit } from "@/lib/audit";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const body = await req.json().catch(() => ({}));
  const action = (body.action || "CONFIRM").toUpperCase();

  const permAction = action === "REJECT" ? "reject" : "approve";
  const authRes = await requirePermission("goods_receipts", permAction);
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const existing = await prisma.purchaseReceipt.findFirst({
      where: { id, purchaseOrder: { store: { organizationId: ctx.organizationId } } },
    });
    if (!existing) {
      return NextResponse.json({ error: "Goods receipt not found" }, { status: 404 });
    }

    if (action === "REJECT") {
      if (existing.status === "CONFIRMED") {
        return NextResponse.json({ error: "Cannot reject an already confirmed receipt" }, { status: 409 });
      }
      const rejected = await prisma.$transaction(async (tx) => {
        const updated = await tx.purchaseReceipt.update({
          where: { id },
          data: {
            status: "REJECTED",
            rejectedBy: ctx.userId,
            rejectedReason: body.reason || "Rejected by approver",
          },
        });
        await tx.approvalRequest.updateMany({
          where: { entityType: "GRN", entityId: id, status: "PENDING" },
          data: {
            status: "REJECTED",
            reviewedBy: ctx.userId,
            reviewedAt: new Date(),
            reviewNote: body.reason || "Rejected",
          },
        });
        await logAudit(
          {
            organizationId: ctx.organizationId,
            storeId: ctx.storeId,
            actorId: ctx.userId,
            action: "GRN_REJECTED",
            entityType: "GOODS_RECEIPT",
            entityId: id,
            newValues: { reason: body.reason || "Rejected" },
          },
          tx
        );
        return updated;
      });
      return NextResponse.json({ success: true, data: rejected });
    }

    // CONFIRM / APPROVE (idempotent inside confirmGoodsReceiptTx)
    const result = await prisma.$transaction(async (tx) => {
      const conf = await confirmGoodsReceiptTx(tx, id, ctx.userId, ctx.organizationId);
      await tx.approvalRequest.updateMany({
        where: { entityType: "GRN", entityId: id, status: "PENDING" },
        data: {
          status: "APPROVED",
          reviewedBy: ctx.userId,
          reviewedAt: new Date(),
          reviewNote: body.note || "Approved & posted to batch stock",
        },
      });
      return conf;
    });

    return NextResponse.json({ success: true, data: result });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to process goods receipt" }, { status: 400 });
  }
}
