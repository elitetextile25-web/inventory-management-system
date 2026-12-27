import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { allocateBatchesForSaleTx } from "@/lib/posting";
import { addDec, mulDec, subDec, sumDec } from "@/lib/decimal";
import { z } from "zod";

const SaleItemSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  quantity: z.coerce.number().positive("Quantity must be greater than 0"),
  unitPrice: z.coerce.number().min(0, "Unit price cannot be negative"),
  discountAmount: z.coerce.number().min(0).default(0),
  taxAmount: z.coerce.number().min(0).default(0),
  lineTotal: z.coerce.number().min(0).optional(),
  productName: z.string(),
  productSku: z.string(),
  unitCost: z.coerce.number().default(0),
});

const CreateSaleSchema = z.object({
  customerId: z.string().optional().nullable(),
  invoiceNumber: z.string().min(1, "Invoice number is required"),
  saleDate: z.string().optional(),
  channel: z.enum(["INVOICE", "POS"]).default("INVOICE"),
  status: z.enum(["DRAFT", "CONFIRMED", "PARTIALLY_PAID", "PAID", "COMPLETED"]).default("CONFIRMED"),
  discountAmount: z.coerce.number().min(0).default(0),
  taxAmount: z.coerce.number().min(0).default(0),
  paidAmount: z.coerce.number().min(0).default(0),
  paymentMethod: z.enum(["CASH", "BANK", "CARD", "MOBILE_BANKING", "CHEQUE", "OTHER"]).default("CASH"),
  cashAccountId: z.string().optional().nullable(),
  idempotencyKey: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  items: z.array(SaleItemSchema).min(1, "At least one item is required"),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("sales", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  const where: any = { store: { organizationId: ctx.organizationId } };
  if (status && status !== "ALL") where.status = status;

  const sales = await prisma.sales.findMany({
    where,
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      items: {
        include: {
          batchAllocations: {
            include: { batch: { select: { batchNumber: true, landedUnitCost: true } } },
          },
        },
      },
    },
    orderBy: { saleDate: "desc" },
    take: 100,
  });

  return NextResponse.json({ data: sales });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("sales", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CreateSaleSchema.parse(body);

    if (validated.idempotencyKey) {
      const dup = await prisma.sales.findUnique({
        where: { idempotencyKey: validated.idempotencyKey },
        include: { items: true, customer: true },
      });
      if (dup) {
        return NextResponse.json({ success: true, data: dup, duplicatePrevented: true });
      }
    }

    const org = await prisma.organization.findUnique({
      where: { id: ctx.organizationId },
      select: { allowNegativeStock: true, defaultBatchPolicy: true },
    });

    let invNumber = validated.invoiceNumber.trim();
    const existing = await prisma.sales.findUnique({
      where: { storeId_invoiceNumber: { storeId: ctx.storeId, invoiceNumber: invNumber } },
    });
    if (existing) {
      invNumber = `${invNumber}-${Math.floor(1000 + Math.random() * 9000)}`;
    }

    const itemLineTotals = validated.items.map((item) =>
      Math.max(0, subDec(mulDec(item.quantity, item.unitPrice, 4), item.discountAmount || 0, 2))
    );
    const calculatedSubtotal = sumDec(itemLineTotals, 2);
    const calculatedGrandTotal = Math.max(
      0,
      addDec(subDec(calculatedSubtotal, validated.discountAmount || 0, 2), validated.taxAmount || 0, 2)
    );
    const actualPaid = Math.min(validated.paidAmount || 0, calculatedGrandTotal);
    const calculatedDueAmount = Math.max(0, subDec(calculatedGrandTotal, actualPaid, 2));

    let saleStatus: any = validated.status;
    if (saleStatus !== "DRAFT") {
      if (actualPaid >= calculatedGrandTotal && calculatedGrandTotal > 0) {
        saleStatus = "PAID";
      } else if (actualPaid > 0) {
        saleStatus = "PARTIALLY_PAID";
      } else {
        saleStatus = "CONFIRMED";
      }
    }

    const policy = (org?.defaultBatchPolicy === "LIFO" ? "LIFO" : "FIFO") as "FIFO" | "LIFO";
    const allowNegativeStock = org?.allowNegativeStock ?? false;

    const sale = await prisma.$transaction(async (tx) => {
      const preparedItems: any[] = [];
      let totalSaleCogs = 0;

      for (let i = 0; i < validated.items.length; i++) {
        const item = validated.items[i];
        const lt = itemLineTotals[i];

        if (saleStatus !== "DRAFT") {
          const batchRes = await allocateBatchesForSaleTx(tx, {
            organizationId: ctx.organizationId,
            storeId: ctx.storeId,
            productId: item.productId,
            productName: item.productName,
            quantity: item.quantity,
            fallbackUnitCost: item.unitCost,
            allowNegativeStock,
            policy,
          });
          totalSaleCogs = addDec(totalSaleCogs, batchRes.cogsTotal, 2);
          preparedItems.push({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: item.discountAmount,
            taxAmount: item.taxAmount,
            lineTotal: lt,
            unitCost: batchRes.effectiveUnitCost,
            cogsTotal: batchRes.cogsTotal,
            productName: item.productName,
            productSku: item.productSku,
            allocations: batchRes.allocations,
          });
        } else {
          preparedItems.push({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: item.discountAmount,
            taxAmount: item.taxAmount,
            lineTotal: lt,
            unitCost: item.unitCost,
            cogsTotal: 0,
            productName: item.productName,
            productSku: item.productSku,
            allocations: [],
          });
        }
      }

      const createdSale = await tx.sales.create({
        data: {
          storeId: ctx.storeId,
          customerId: validated.customerId || null,
          salespersonId: ctx.userId,
          invoiceNumber: invNumber,
          saleDate: validated.saleDate ? new Date(validated.saleDate) : new Date(),
          channel: validated.channel,
          status: saleStatus,
          subtotal: calculatedSubtotal,
          discountAmount: validated.discountAmount,
          taxAmount: validated.taxAmount,
          grandTotal: calculatedGrandTotal,
          paidAmount: actualPaid,
          dueAmount: calculatedDueAmount,
          cogsTotal: totalSaleCogs,
          idempotencyKey: validated.idempotencyKey || null,
          notes: validated.notes || null,
          createdBy: ctx.userId,
          items: {
            create: preparedItems.map((pi) => ({
              productId: pi.productId,
              quantity: pi.quantity,
              unitPrice: pi.unitPrice,
              discountAmount: pi.discountAmount,
              taxAmount: pi.taxAmount,
              lineTotal: pi.lineTotal,
              unitCost: pi.unitCost,
              cogsTotal: pi.cogsTotal,
              productName: pi.productName,
              productSku: pi.productSku,
              ...(pi.allocations.length > 0
                ? {
                    batchAllocations: {
                      create: pi.allocations.map((a: any) => ({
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
        include: {
          items: {
            include: {
              batchAllocations: {
                include: { batch: { select: { batchNumber: true, landedUnitCost: true } } },
              },
            },
          },
          customer: true,
        },
      });

      if (saleStatus !== "DRAFT") {
        // Deduct InventoryBalance + create per-batch / item StockMovements
        for (const pi of preparedItems) {
          await tx.inventoryBalance.upsert({
            where: { storeId_productId: { storeId: ctx.storeId, productId: pi.productId } },
            update: { quantity: { decrement: pi.quantity } },
            create: {
              storeId: ctx.storeId,
              productId: pi.productId,
              quantity: -pi.quantity,
              averageCost: pi.unitCost,
            },
          });

          if (pi.allocations.length > 0) {
            for (const a of pi.allocations) {
              await tx.stockMovement.create({
                data: {
                  storeId: ctx.storeId,
                  productId: pi.productId,
                  batchId: a.batchId,
                  type: "SALE",
                  quantity: a.quantity,
                  unitCost: a.landedUnitCost,
                  referenceType: "SALE",
                  referenceId: createdSale.id,
                  notes: `Invoice ${invNumber} — Batch ${a.batchNumber} (${a.quantity} units)`,
                  createdBy: ctx.userId,
                },
              });
            }
          } else {
            await tx.stockMovement.create({
              data: {
                storeId: ctx.storeId,
                productId: pi.productId,
                type: "SALE",
                quantity: pi.quantity,
                unitCost: pi.unitCost,
                referenceType: "SALE",
                referenceId: createdSale.id,
                notes: `Invoice ${invNumber} (${pi.quantity} units)`,
                createdBy: ctx.userId,
              },
            });
          }
        }

        if (validated.customerId) {
          await tx.customerTransaction.create({
            data: {
              customerId: validated.customerId,
              type: "SALE",
              amount: calculatedGrandTotal,
              referenceId: createdSale.id,
              notes: `Invoice ${invNumber}`,
              createdBy: ctx.userId,
            },
          });
        }

        if (actualPaid > 0) {
          const payment = await tx.payment.create({
            data: {
              organizationId: ctx.organizationId,
              storeId: ctx.storeId,
              customerId: validated.customerId || null,
              saleId: createdSale.id,
              cashAccountId: validated.cashAccountId || null,
              type: "SALE_PAYMENT",
              method: validated.paymentMethod,
              currency: "BDT",
              exchangeRate: 1,
              amount: actualPaid,
              bdtAmount: actualPaid,
              reference: invNumber,
              status: "COMPLETED",
              createdBy: ctx.userId,
            },
          });

          if (validated.customerId) {
            await tx.customerTransaction.create({
              data: {
                customerId: validated.customerId,
                type: "PAYMENT",
                amount: actualPaid,
                referenceId: payment.id,
                notes: `Receipt for Invoice ${invNumber}`,
                createdBy: ctx.userId,
              },
            });
          }

          if (validated.cashAccountId) {
            const acct = await tx.cashAccount.findUnique({ where: { id: validated.cashAccountId } });
            if (acct) {
              const newBal = addDec(acct.currentBalance, actualPaid, 2);
              await tx.cashAccount.update({
                where: { id: acct.id },
                data: { currentBalance: newBal },
              });
              await tx.cashTransaction.create({
                data: {
                  cashAccountId: acct.id,
                  type: "IN",
                  amount: actualPaid,
                  balance: newBal,
                  referenceType: "SALE",
                  referenceId: createdSale.id,
                  notes: `Receipt for Invoice ${invNumber}`,
                  createdBy: ctx.userId,
                },
              });
            }
          }
        }
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: saleStatus === "DRAFT" ? "SALE_DRAFT_CREATED" : "SALE_CONFIRMED",
          entityType: "SALE",
          entityId: createdSale.id,
          newValues: {
            invoiceNumber: invNumber,
            grandTotal: calculatedGrandTotal,
            cogsTotal: totalSaleCogs,
            status: saleStatus,
          },
        },
        tx
      );

      return createdSale;
    });

    return NextResponse.json({ success: true, data: sale });
  } catch (error: any) {
    console.error("POST sale error:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message || "Validation error" }, { status: 400 });
    }
    return NextResponse.json({ error: error.message || "Failed to create invoice" }, { status: 400 });
  }
}
