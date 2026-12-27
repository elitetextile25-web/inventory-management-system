import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { allocateBatchesForSaleTx } from "@/lib/posting";
import { addDec, toNumber } from "@/lib/decimal";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const body = await req.json().catch(() => ({}));
  const action = (body.action || "").toUpperCase();
  const permAction = action === "CONVERT_TO_INVOICE" || action === "CONFIRM" ? "edit" : "edit";
  const authRes = await requirePermission("memos", permAction);
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const memo = await prisma.memo.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { items: { include: { product: { select: { purchaseCost: true } } } } },
    });
    if (!memo) return NextResponse.json({ error: "Memo not found" }, { status: 404 });

    if (action === "CONFIRM") {
      if (memo.status !== "DRAFT") {
        return NextResponse.json({ error: `Cannot confirm a ${memo.status} memo` }, { status: 409 });
      }
      const updated = await prisma.memo.update({
        where: { id },
        data: { status: "CONFIRMED" },
      });
      await logAudit({
        organizationId: ctx.organizationId,
        storeId: ctx.storeId,
        actorId: ctx.userId,
        action: "MEMO_CONFIRMED",
        entityType: "MEMO",
        entityId: id,
      });
      return NextResponse.json({ success: true, data: updated });
    }

    if (action === "CANCEL") {
      if (memo.status === "CONVERTED") {
        return NextResponse.json({ error: "Cannot cancel a memo already converted to an invoice" }, { status: 409 });
      }
      const updated = await prisma.memo.update({
        where: { id },
        data: { status: "CANCELLED" },
      });
      await logAudit({
        organizationId: ctx.organizationId,
        storeId: ctx.storeId,
        actorId: ctx.userId,
        action: "MEMO_CANCELLED",
        entityType: "MEMO",
        entityId: id,
      });
      return NextResponse.json({ success: true, data: updated });
    }

    if (action === "CONVERT_TO_INVOICE") {
      // Idempotency / duplicate invoice prevention
      if (memo.status === "CONVERTED" || memo.convertedSaleId) {
        const existingSale = memo.convertedSaleId
          ? await prisma.sales.findUnique({ where: { id: memo.convertedSaleId } })
          : await prisma.sales.findUnique({ where: { memoId: memo.id } });
        return NextResponse.json(
          {
            error: `Memo ${memo.memoNumber} was already converted to Invoice ${existingSale?.invoiceNumber || ""}`,
            sale: existingSale,
          },
          { status: 409 }
        );
      }
      if (memo.status !== "CONFIRMED") {
        return NextResponse.json(
          { error: "Only CONFIRMED memos can be converted to a Sales Invoice." },
          { status: 400 }
        );
      }

      const org = await prisma.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { allowNegativeStock: true, defaultBatchPolicy: true },
      });
      const allowNegativeStock = org?.allowNegativeStock ?? false;
      const policy = (org?.defaultBatchPolicy === "LIFO" ? "LIFO" : "FIFO") as "FIFO" | "LIFO";

      const result = await prisma.$transaction(async (tx) => {
        const salesCount = await tx.sales.count({ where: { storeId: memo.storeId } });
        const invoiceNumber = `INV-${new Date().getFullYear()}-${String(salesCount + 1).padStart(4, "0")}`;

        let totalCogs = 0;
        const preparedItems: any[] = [];

        for (const item of memo.items) {
          const batchRes = await allocateBatchesForSaleTx(tx, {
            organizationId: ctx.organizationId,
            storeId: memo.storeId,
            productId: item.productId,
            productName: item.productName,
            quantity: toNumber(item.quantity),
            fallbackUnitCost: toNumber(item.product?.purchaseCost, 0),
            allowNegativeStock,
            policy,
          });
          totalCogs = addDec(totalCogs, batchRes.cogsTotal, 2);
          preparedItems.push({
            item,
            allocations: batchRes.allocations,
            cogsTotal: batchRes.cogsTotal,
            effectiveUnitCost: batchRes.effectiveUnitCost,
          });
        }

        const createdSale = await tx.sales.create({
          data: {
            storeId: memo.storeId,
            customerId: memo.customerId,
            salespersonId: ctx.userId,
            invoiceNumber,
            saleDate: new Date(),
            channel: "INVOICE",
            status: "CONFIRMED",
            subtotal: memo.subtotal,
            discountAmount: memo.discountAmount,
            taxAmount: 0,
            grandTotal: memo.grandTotal,
            paidAmount: 0,
            dueAmount: memo.grandTotal,
            cogsTotal: totalCogs,
            memoId: memo.id,
            notes: `Converted from Memo ${memo.memoNumber}${memo.notes ? ` — ${memo.notes}` : ""}`,
            createdBy: ctx.userId,
            items: {
              create: preparedItems.map(({ item, allocations, cogsTotal, effectiveUnitCost }) => ({
                productId: item.productId,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                discountAmount: item.discountAmount,
                taxAmount: 0,
                lineTotal: item.lineTotal,
                unitCost: effectiveUnitCost,
                cogsTotal,
                productName: item.productName,
                productSku: item.productSku,
                ...(allocations.length > 0
                  ? {
                      batchAllocations: {
                        create: allocations.map((a: any) => ({
                          batchId: a.batchId,
                          quantity: a.quantity,
                          landedUnitCost: a.landedUnitCost,
                          totalCost: a.totalCost,
                        })),
                      },
                    }
                  : {}),
              })),
            },
          },
        });

        for (const { item, allocations, effectiveUnitCost } of preparedItems) {
          await tx.inventoryBalance.upsert({
            where: { storeId_productId: { storeId: memo.storeId, productId: item.productId } },
            update: { quantity: { decrement: item.quantity } },
            create: {
              storeId: memo.storeId,
              productId: item.productId,
              quantity: -toNumber(item.quantity),
              averageCost: effectiveUnitCost,
            },
          });

          if (allocations.length > 0) {
            for (const a of allocations) {
              await tx.stockMovement.create({
                data: {
                  storeId: memo.storeId,
                  productId: item.productId,
                  batchId: a.batchId,
                  type: "SALE",
                  quantity: a.quantity,
                  unitCost: a.landedUnitCost,
                  referenceType: "SALE",
                  referenceId: createdSale.id,
                  notes: `Invoice ${invoiceNumber} (from ${memo.memoNumber}) — Batch ${a.batchNumber}`,
                  createdBy: ctx.userId,
                },
              });
            }
          }
        }

        if (memo.customerId) {
          await tx.customerTransaction.create({
            data: {
              customerId: memo.customerId,
              type: "SALE",
              amount: memo.grandTotal,
              referenceId: createdSale.id,
              notes: `Invoice ${invoiceNumber} from Memo ${memo.memoNumber}`,
              createdBy: ctx.userId,
            },
          });
        }

        await tx.memo.update({
          where: { id: memo.id },
          data: { status: "CONVERTED", convertedSaleId: createdSale.id },
        });

        await logAudit(
          {
            organizationId: ctx.organizationId,
            storeId: memo.storeId,
            actorId: ctx.userId,
            action: "MEMO_CONVERTED_TO_INVOICE",
            entityType: "MEMO",
            entityId: memo.id,
            newValues: { invoiceNumber, saleId: createdSale.id },
          },
          tx
        );

        return createdSale;
      });

      return NextResponse.json({ success: true, data: result });
    }

    return NextResponse.json({ error: "Unsupported memo action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Memo action failed" }, { status: 400 });
  }
}
