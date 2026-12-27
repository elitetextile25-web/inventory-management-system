import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, toNumber } from "@/lib/decimal";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const body = await req.json().catch(() => ({}));
  const action = (body.action || "APPROVE").toUpperCase();
  const authRes = await requirePermission("reconciliation", action === "REJECT" ? "reject" : "approve");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const rec = await prisma.stockReconciliation.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: { include: { product: { select: { id: true, name: true, purchaseCost: true } } } } },
    });
    if (!rec) return NextResponse.json({ error: "Reconciliation not found" }, { status: 404 });
    if (rec.status === "APPROVED") {
      return NextResponse.json({ success: true, data: rec, alreadyApproved: true });
    }
    if (rec.status === "REJECTED") {
      return NextResponse.json({ error: "Reconciliation was already rejected" }, { status: 409 });
    }

    if (action === "REJECT") {
      const updated = await prisma.$transaction(async (tx) => {
        const res = await tx.stockReconciliation.update({
          where: { id },
          data: {
            status: "REJECTED",
            rejectedBy: ctx.userId,
            rejectedReason: body.reason || "Rejected by approver",
          },
        });
        await tx.approvalRequest.updateMany({
          where: { entityType: "RECONCILIATION", entityId: id, status: "PENDING" },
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
            storeId: rec.storeId,
            actorId: ctx.userId,
            action: "STOCK_RECONCILIATION_REJECTED",
            entityType: "STOCK_RECONCILIATION",
            entityId: id,
            newValues: { reason: body.reason || "Rejected" },
          },
          tx
        );
        return res;
      });
      return NextResponse.json({ success: true, data: updated });
    }

    // APPROVE: Post traceable StockAdjustment & StockMovements for items with variance != 0
    const approved = await prisma.$transaction(async (tx) => {
      const varianceItems = rec.items.filter((i) => toNumber(i.varianceQty) !== 0);

      if (varianceItems.length > 0) {
        const adj = await tx.stockAdjustment.create({
          data: {
            storeId: rec.storeId,
            reference: `ADJ-${rec.reference}`,
            reason: `Daily Reconciliation Variance (${rec.reference})`,
            notes: rec.notes || null,
            status: "APPROVED",
            approvedBy: ctx.userId,
            approvedAt: new Date(),
            createdBy: ctx.userId,
            items: {
              create: varianceItems.map((i) => ({
                productId: i.productId,
                systemQuantity: i.expectedClosingQty,
                adjustedQuantity: i.physicalQty,
                difference: i.varianceQty,
                notes: i.reason || "Reconciliation variance",
              })),
            },
          },
        });

        for (const item of varianceItems) {
          const diff = toNumber(item.varianceQty);
          const absDiff = Math.abs(diff);

          const bal = await tx.inventoryBalance.findUnique({
            where: { storeId_productId: { storeId: rec.storeId, productId: item.productId } },
          });
          const unitCost = toNumber(bal?.averageCost, toNumber(item.product?.purchaseCost, 0));

          await tx.inventoryBalance.upsert({
            where: { storeId_productId: { storeId: rec.storeId, productId: item.productId } },
            update: { quantity: { increment: diff } },
            create: {
              storeId: rec.storeId,
              productId: item.productId,
              quantity: toNumber(item.physicalQty),
              averageCost: unitCost,
            },
          });

          // Adjust latest batch if reducing/increasing so batch stock matches
          const targetBatch = await tx.inventoryBatch.findFirst({
            where: {
              organizationId: ctx.organizationId,
              storeId: rec.storeId,
              productId: item.productId,
              ...(diff < 0 ? { qtyRemaining: { gt: 0 } } : {}),
            },
            orderBy: { receivedDate: "desc" },
          });
          if (targetBatch) {
            const batchChange = diff < 0 ? -Math.min(absDiff, toNumber(targetBatch.qtyRemaining)) : absDiff;
            await tx.inventoryBatch.update({
              where: { id: targetBatch.id },
              data: {
                qtyAdjusted: addDec(targetBatch.qtyAdjusted, batchChange, 4),
                qtyRemaining: addDec(targetBatch.qtyRemaining, batchChange, 4),
              },
            });
          }

          await tx.stockMovement.create({
            data: {
              storeId: rec.storeId,
              productId: item.productId,
              batchId: targetBatch?.id || null,
              type: diff > 0 ? "ADJUSTMENT_IN" : "ADJUSTMENT_OUT",
              quantity: absDiff,
              unitCost,
              referenceType: "STOCK_RECONCILIATION",
              referenceId: adj.id,
              notes: `Reconciliation ${rec.reference}: ${item.reason || "Physical count variance"}`,
              createdBy: ctx.userId,
            },
          });
        }
      }

      const updatedRec = await tx.stockReconciliation.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedBy: ctx.userId,
          approvedAt: new Date(),
        },
      });

      await tx.approvalRequest.updateMany({
        where: { entityType: "RECONCILIATION", entityId: id, status: "PENDING" },
        data: {
          status: "APPROVED",
          reviewedBy: ctx.userId,
          reviewedAt: new Date(),
          reviewNote: body.note || "Reconciliation approved and adjustments posted",
        },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: rec.storeId,
          actorId: ctx.userId,
          action: "STOCK_RECONCILIATION_APPROVED",
          entityType: "STOCK_RECONCILIATION",
          entityId: id,
          newValues: { reference: rec.reference, adjustedItems: varianceItems.length },
        },
        tx
      );

      return updatedRec;
    });

    return NextResponse.json({ success: true, data: approved });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to process reconciliation" }, { status: 400 });
  }
}
