import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, toNumber } from "@/lib/decimal";
import { serializeData } from "@/lib/utils";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("sales", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const sale = await prisma.sales.findFirst({
      where: {
        store: { organizationId: ctx.organizationId },
        OR: [{ id }, { invoiceNumber: id }],
      },
      include: {
        customer: true,
        store: true,
        salesperson: { select: { id: true, name: true, email: true } },
        items: {
          include: {
            product: { include: { unit: true } },
            batchAllocations: {
              include: {
                batch: {
                  select: { id: true, batchNumber: true, landedUnitCost: true, shipmentId: true },
                },
              },
            },
          },
        },
        payments: { orderBy: { paymentDate: "desc" } },
      },
    });

    if (!sale) {
      return NextResponse.json({ error: "Sale not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: serializeData(sale) });
  } catch (error: any) {
    console.error("GET sale by ID error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch sale details" },
      { status: 500 }
    );
  }
}

/**
 * Controlled Sale Reversal / Void (never hard-deletes posted invoices)
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("sales", "reverse");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const body = await req.json().catch(() => ({}));
    if ((body.action || "").toUpperCase() !== "VOID") {
      return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }

    const sale = await prisma.sales.findFirst({
      where: { id, store: { organizationId: ctx.organizationId } },
      include: { items: { include: { batchAllocations: true } }, payments: true },
    });
    if (!sale) return NextResponse.json({ error: "Sale not found" }, { status: 404 });
    if (sale.status === "VOIDED") {
      return NextResponse.json({ error: "Sale is already voided" }, { status: 409 });
    }

    const reason = body.reason?.trim() || "Invoice reversed / voided";

    const voided = await prisma.$transaction(async (tx) => {
      if (sale.status !== "DRAFT") {
        // Restore inventory & batch quantities
        for (const item of sale.items) {
          await tx.inventoryBalance.upsert({
            where: { storeId_productId: { storeId: sale.storeId, productId: item.productId } },
            update: { quantity: { increment: toNumber(item.quantity) } },
            create: {
              storeId: sale.storeId,
              productId: item.productId,
              quantity: toNumber(item.quantity),
              averageCost: toNumber(item.unitCost),
            },
          });

          for (const alloc of item.batchAllocations) {
            const batch = await tx.inventoryBatch.findUnique({ where: { id: alloc.batchId } });
            if (batch) {
              await tx.inventoryBatch.update({
                where: { id: batch.id },
                data: {
                  qtySold: Math.max(0, subDec(batch.qtySold, alloc.quantity, 4)),
                  qtyRemaining: addDec(batch.qtyRemaining, alloc.quantity, 4),
                },
              });
            }
          }

          await tx.stockMovement.create({
            data: {
              storeId: sale.storeId,
              productId: item.productId,
              type: "SALE_RETURN",
              quantity: toNumber(item.quantity),
              unitCost: toNumber(item.unitCost),
              referenceType: "SALE_VOID",
              referenceId: sale.id,
              notes: `Reversal of Invoice ${sale.invoiceNumber}: ${reason}`,
              createdBy: ctx.userId,
            },
          });
        }

        // Reverse customer transaction
        if (sale.customerId) {
          await tx.customerTransaction.create({
            data: {
              customerId: sale.customerId,
              type: "SALE_RETURN",
              amount: toNumber(sale.grandTotal),
              referenceId: sale.id,
              notes: `Voided Invoice ${sale.invoiceNumber}: ${reason}`,
              createdBy: ctx.userId,
            },
          });
        }

        // Void linked completed payments & reverse cash accounts
        for (const p of sale.payments) {
          if (p.status !== "COMPLETED") continue;
          await tx.payment.update({
            where: { id: p.id },
            data: { status: "VOIDED", reversalReason: reason },
          });
          if (p.cashAccountId) {
            const acct = await tx.cashAccount.findUnique({ where: { id: p.cashAccountId } });
            if (acct) {
              const newBal = subDec(acct.currentBalance, p.amount, 2);
              await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: newBal } });
              await tx.cashTransaction.create({
                data: {
                  cashAccountId: acct.id,
                  type: "OUT",
                  amount: p.amount,
                  balance: newBal,
                  referenceType: "SALE_VOID",
                  referenceId: sale.id,
                  notes: `Reversal of payment for voided Invoice ${sale.invoiceNumber}`,
                  createdBy: ctx.userId,
                },
              });
            }
          }
        }
      }

      const updated = await tx.sales.update({
        where: { id: sale.id },
        data: {
          status: "VOIDED",
          dueAmount: 0,
          voidReason: reason,
          voidedBy: ctx.userId,
          voidedAt: new Date(),
        },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: sale.storeId,
          actorId: ctx.userId,
          action: "SALE_VOIDED",
          entityType: "SALE",
          entityId: sale.id,
          oldValues: { status: sale.status, grandTotal: toNumber(sale.grandTotal) },
          newValues: { status: "VOIDED", reason },
        },
        tx
      );

      return updated;
    });

    return NextResponse.json({ success: true, data: voided });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to reverse invoice" }, { status: 400 });
  }
}
