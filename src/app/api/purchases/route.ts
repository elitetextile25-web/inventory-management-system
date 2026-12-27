import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { confirmGoodsReceiptTx } from "@/lib/posting";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const PurchaseItemSchema = z.object({
  productId: z.string().min(1, "Product is required"),
  quantity: z.coerce.number().positive("Quantity must be greater than 0"),
  unitCost: z.coerce.number().min(0, "Unit cost cannot be negative"),
  weight: z.coerce.number().min(0).optional().nullable(),
  discountAmount: z.coerce.number().min(0).default(0),
  taxAmount: z.coerce.number().min(0).default(0),
  lineTotal: z.coerce.number().min(0).optional(),
  productName: z.string(),
  productSku: z.string(),
});

const CreatePurchaseSchema = z.object({
  supplierId: z.string().min(1, "Supplier is required"),
  purchaseSourceId: z.string().optional().nullable(),
  storageLocationId: z.string().optional().nullable(),
  orderNumber: z.string().min(1, "Order number is required"),
  orderDate: z.string().optional(),
  expectedDate: z.string().optional().nullable(),
  currency: z.enum(["BDT", "RMB"]).optional(),
  exchangeRate: z.coerce.number().positive().optional(),
  status: z
    .enum(["DRAFT", "ORDERED", "RECEIVED", "PARTIALLY_PAID", "PAID"])
    .default("ORDERED"),
  receiveImmediately: z.boolean().default(false),
  discountAmount: z.coerce.number().min(0).default(0),
  taxAmount: z.coerce.number().min(0).default(0),
  shippingCost: z.coerce.number().min(0).default(0),
  paidAmount: z.coerce.number().min(0).default(0),
  paymentMethod: z
    .enum(["CASH", "BANK", "CARD", "MOBILE_BANKING", "CHEQUE", "OTHER"])
    .default("BANK"),
  cashAccountId: z.string().optional().nullable(),
  idempotencyKey: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  items: z.array(PurchaseItemSchema).min(1, "At least one item is required"),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("purchases", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  const where: any = { store: { organizationId: ctx.organizationId } };
  if (status && status !== "ALL") where.status = status;

  const orders = await prisma.purchaseOrder.findMany({
    where,
    include: {
      supplier: { select: { id: true, name: true, currency: true, country: true } },
      items: true,
      shipments: { select: { id: true, shipmentNumber: true, freightMode: true, status: true } },
      receipts: { select: { id: true, receiptNumber: true, status: true } },
    },
    orderBy: { orderDate: "desc" },
  });

  return NextResponse.json({ data: orders });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("purchases", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CreatePurchaseSchema.parse(body);

    if (validated.idempotencyKey) {
      const existingDup = await prisma.purchaseOrder.findUnique({
        where: { idempotencyKey: validated.idempotencyKey },
      });
      if (existingDup) {
        return NextResponse.json({ success: true, data: existingDup, duplicatePrevented: true });
      }
    }

    const [supplier, org] = await Promise.all([
      prisma.supplier.findFirst({
        where: { id: validated.supplierId, organizationId: ctx.organizationId },
      }),
      prisma.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { requireGrnApproval: true },
      }),
    ]);

    if (!supplier) {
      return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
    }

    const currency = (validated.currency || supplier.currency || "BDT").toUpperCase();
    const defaultRate = currency === "RMB" ? await getDefaultRmbToBdtRate(ctx.organizationId) : 1;
    const rate = currency === "RMB" ? toNumber(validated.exchangeRate, defaultRate) : 1;

    let orderNum = validated.orderNumber.trim();
    const existingNum = await prisma.purchaseOrder.findUnique({
      where: { storeId_orderNumber: { storeId: ctx.storeId, orderNumber: orderNum } },
    });
    if (existingNum) {
      orderNum = `${orderNum}-${Math.floor(1000 + Math.random() * 9000)}`;
    }

    const itemSubtotals = validated.items.map((item) =>
      Math.max(0, subDec(mulDec(item.quantity, item.unitCost, 4), item.discountAmount || 0, 2))
    );
    const calculatedSubtotal = sumDec(itemSubtotals, 2);
    const calculatedGrandTotal = Math.max(
      0,
      addDec(
        addDec(subDec(calculatedSubtotal, validated.discountAmount || 0, 2), validated.taxAmount || 0, 2),
        validated.shippingCost || 0,
        2
      )
    );
    const bdtSubtotal = mulDec(calculatedSubtotal, rate, 2);
    const bdtGrandTotal = mulDec(calculatedGrandTotal, rate, 2);
    const calculatedDueAmount = Math.max(0, subDec(calculatedGrandTotal, validated.paidAmount || 0, 2));

    let purchaseStatus: string = validated.status;
    // Never mark stock RECEIVED on PO creation unless GRN is actually created & confirmed below
    if (purchaseStatus === "RECEIVED" && !validated.receiveImmediately) {
      purchaseStatus = "ORDERED";
    }
    if (purchaseStatus !== "DRAFT") {
      if (validated.paidAmount >= calculatedGrandTotal && calculatedGrandTotal > 0) {
        purchaseStatus = "PAID";
      } else if (validated.paidAmount > 0) {
        purchaseStatus = "PARTIALLY_PAID";
      }
    }

    const order = await prisma.$transaction(async (tx) => {
      const createdOrder = await tx.purchaseOrder.create({
        data: {
          storeId: ctx.storeId,
          supplierId: validated.supplierId,
          purchaseSourceId: validated.purchaseSourceId || null,
          storageLocationId: validated.storageLocationId || null,
          orderNumber: orderNum,
          orderDate: validated.orderDate ? new Date(validated.orderDate) : new Date(),
          expectedDate: validated.expectedDate ? new Date(validated.expectedDate) : null,
          status: purchaseStatus as any,
          currency,
          exchangeRate: rate,
          subtotal: calculatedSubtotal,
          bdtSubtotal,
          discountAmount: validated.discountAmount,
          taxAmount: validated.taxAmount,
          shippingCost: validated.shippingCost,
          grandTotal: calculatedGrandTotal,
          bdtGrandTotal,
          paidAmount: validated.paidAmount,
          dueAmount: calculatedDueAmount,
          idempotencyKey: validated.idempotencyKey || null,
          notes: validated.notes || null,
          createdBy: ctx.userId,
          items: {
            create: validated.items.map((item, idx) => {
              const lt = itemSubtotals[idx];
              const bdtUc = mulDec(item.unitCost, rate, 4);
              return {
                productId: item.productId,
                quantity: item.quantity,
                shippedQty: 0,
                receivedQty: 0,
                unitCost: item.unitCost,
                bdtUnitCost: bdtUc,
                weight: item.weight ?? null,
                discountAmount: item.discountAmount,
                taxAmount: item.taxAmount,
                lineTotal: lt,
                bdtLineTotal: mulDec(lt, rate, 2),
                productName: item.productName,
                productSku: item.productSku,
              };
            }),
          },
        },
        include: {
          items: true,
          supplier: true,
          storageLocation: true,
        },
      });

      if (purchaseStatus !== "DRAFT") {
        await tx.supplierTransaction.create({
          data: {
            supplierId: validated.supplierId,
            type: "PURCHASE",
            amount: calculatedGrandTotal,
            currency,
            exchangeRate: rate,
            bdtAmount: bdtGrandTotal,
            referenceId: createdOrder.id,
            notes: `PO ${orderNum} (${currency} @ ${rate})`,
            createdBy: ctx.userId,
          },
        });
      }

      if (validated.paidAmount > 0) {
        const bdtPaid = mulDec(validated.paidAmount, rate, 2);
        await tx.payment.create({
          data: {
            organizationId: ctx.organizationId,
            storeId: ctx.storeId,
            supplierId: validated.supplierId,
            purchaseOrderId: createdOrder.id,
            cashAccountId: validated.cashAccountId || null,
            type: "PURCHASE_PAYMENT",
            method: validated.paymentMethod,
            currency,
            exchangeRate: rate,
            amount: validated.paidAmount,
            bdtAmount: bdtPaid,
            reference: orderNum,
            status: "COMPLETED",
            createdBy: ctx.userId,
          },
        });

        if (validated.cashAccountId) {
          const acct = await tx.cashAccount.findUnique({ where: { id: validated.cashAccountId } });
          if (acct) {
            const deductAmt = acct.currency === "RMB" ? validated.paidAmount : bdtPaid;
            const newBal = subDec(acct.currentBalance, deductAmt, 2);
            await tx.cashAccount.update({
              where: { id: acct.id },
              data: { currentBalance: newBal },
            });
            await tx.cashTransaction.create({
              data: {
                cashAccountId: acct.id,
                type: "OUT",
                amount: deductAmt,
                balance: newBal,
                referenceType: "PURCHASE",
                referenceId: createdOrder.id,
                notes: `PO ${orderNum} upfront payment`,
                createdBy: ctx.userId,
              },
            });
          }
        }
      }

      // Only create & confirm a GRN immediately if explicitly requested AND approval is disabled
      if (validated.receiveImmediately && !org?.requireGrnApproval) {
        const grnCount = await tx.purchaseReceipt.count({
          where: { purchaseOrder: { store: { organizationId: ctx.organizationId } } },
        });
        const receiptNumber = `GRN-${new Date().getFullYear()}-${String(grnCount + 1).padStart(4, "0")}`;
        const grn = await tx.purchaseReceipt.create({
          data: {
            purchaseOrderId: createdOrder.id,
            storageLocationId: validated.storageLocationId || null,
            receiptNumber,
            receivedDate: new Date(),
            status: "DRAFT",
            createdBy: ctx.userId,
            items: {
              create: createdOrder.items.map((pi) => ({
                purchaseItemId: pi.id,
                productId: pi.productId,
                quantity: pi.quantity,
                unitCost: pi.unitCost,
                bdtUnitCost: pi.bdtUnitCost,
                landedUnitCost: pi.bdtUnitCost,
                productName: pi.productName,
                productSku: pi.productSku,
              })),
            },
          },
        });
        await confirmGoodsReceiptTx(tx, grn.id, ctx.userId, ctx.organizationId);
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "PURCHASE_ORDER_CREATED",
          entityType: "PURCHASE_ORDER",
          entityId: createdOrder.id,
          newValues: {
            orderNumber: orderNum,
            currency,
            exchangeRate: rate,
            grandTotal: calculatedGrandTotal,
            bdtGrandTotal,
          },
        },
        tx
      );

      return createdOrder;
    });

    return NextResponse.json({ success: true, data: order });
  } catch (error: any) {
    console.error("POST purchase error:", error);
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message || "Validation error" }, { status: 400 });
    }
    return NextResponse.json(
      { error: error.message || "Failed to create purchase order" },
      { status: 500 }
    );
  }
}
