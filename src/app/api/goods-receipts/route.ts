import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { confirmGoodsReceiptTx } from "@/lib/posting";
import { addDec, mulDec, subDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CreateGrnSchema = z.object({
  purchaseOrderId: z.string().min(1, "Purchase order is required"),
  shipmentId: z.string().optional().nullable(),
  storageLocationId: z.string().optional().nullable(),
  receivedDate: z.string().optional(),
  submitForApproval: z.boolean().optional(),
  idempotencyKey: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        purchaseItemId: z.string().optional().nullable(),
        productId: z.string().min(1),
        quantity: z.coerce.number().positive(),
      })
    )
    .min(1, "At least one item is required"),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("goods_receipts", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  const where: any = {
    purchaseOrder: { store: { organizationId: ctx.organizationId } },
  };
  if (status && status !== "ALL") where.status = status;

  const receipts = await prisma.purchaseReceipt.findMany({
    where,
    include: {
      purchaseOrder: {
        select: {
          id: true,
          orderNumber: true,
          currency: true,
          exchangeRate: true,
          supplier: { select: { id: true, name: true, currency: true } },
        },
      },
      shipment: {
        select: { id: true, shipmentNumber: true, freightMode: true },
      },
      items: true,
      batches: {
        select: { id: true, batchNumber: true, productId: true, landedUnitCost: true, qtyReceived: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ data: receipts });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("goods_receipts", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CreateGrnSchema.parse(body);

    // Idempotency guard
    if (validated.idempotencyKey) {
      const dup = await prisma.purchaseReceipt.findUnique({
        where: { idempotencyKey: validated.idempotencyKey },
      });
      if (dup) {
        return NextResponse.json({ success: true, data: dup, duplicatePrevented: true });
      }
    }

    const [org, po] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: ctx.organizationId },
        select: { requireGrnApproval: true },
      }),
      prisma.purchaseOrder.findFirst({
        where: { id: validated.purchaseOrderId, store: { organizationId: ctx.organizationId } },
        include: { items: true },
      }),
    ]);

    if (!po) return NextResponse.json({ error: "Purchase order not found" }, { status: 404 });
    if (po.status === "DRAFT" || po.status === "CANCELLED") {
      return NextResponse.json({ error: `Cannot receive goods for a ${po.status} PO` }, { status: 400 });
    }

    let shipment: any = null;
    if (validated.shipmentId) {
      shipment = await prisma.shipment.findFirst({
        where: { id: validated.shipmentId, organizationId: ctx.organizationId },
        include: { items: true, costAllocations: true },
      });
      if (!shipment) return NextResponse.json({ error: "Shipment not found" }, { status: 404 });
    }

    const needsApproval =
      validated.submitForApproval !== undefined
        ? validated.submitForApproval
        : org?.requireGrnApproval ?? true;

    const result = await prisma.$transaction(async (tx) => {
      const count = await tx.purchaseReceipt.count({
        where: { purchaseOrder: { store: { organizationId: ctx.organizationId } } },
      });
      const receiptNumber = `GRN-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      // Pre-validate pending + already received quantities so concurrent receipts don't exceed PO qty
      const itemPayloads = [];
      for (const reqItem of validated.items) {
        const poItem = po.items.find(
          (i) => (reqItem.purchaseItemId && i.id === reqItem.purchaseItemId) || i.productId === reqItem.productId
        );
        if (!poItem) throw new Error(`Product ${reqItem.productId} is not in PO ${po.orderNumber}`);

        const pendingItems = await tx.purchaseReceiptItem.findMany({
          where: {
            productId: poItem.productId,
            receipt: {
              purchaseOrderId: po.id,
              status: { in: ["DRAFT", "PENDING_APPROVAL"] },
            },
          },
          select: { quantity: true },
        });
        const pendingQty = pendingItems.reduce((s, p) => addDec(s, p.quantity, 4), 0);
        const remaining = subDec(poItem.quantity, addDec(poItem.receivedQty, pendingQty, 4), 4);
        if (reqItem.quantity > remaining + 0.0001) {
          throw new Error(
            `Quantity ${reqItem.quantity} for ${poItem.productName} exceeds remaining receivable (${remaining})`
          );
        }

        if (shipment) {
          const shipItem = shipment.items.find((si: any) => si.productId === poItem.productId);
          if (!shipItem) throw new Error(`${poItem.productName} is not in shipment ${shipment.shipmentNumber}`);
          const shipRem = subDec(shipItem.shippedQty, shipItem.receivedQty, 4);
          if (reqItem.quantity > shipRem + 0.0001) {
            throw new Error(
              `Quantity ${reqItem.quantity} for ${poItem.productName} exceeds remaining shipment qty (${shipRem})`
            );
          }
        }

        const rate = toNumber(shipment?.exchangeRate ?? po.exchangeRate, 1);
        const unitCost = toNumber(poItem.unitCost);
        const bdtUnitCost =
          poItem.bdtUnitCost !== null && poItem.bdtUnitCost !== undefined
            ? toNumber(poItem.bdtUnitCost)
            : mulDec(unitCost, rate, 4);

        const alloc = shipment?.costAllocations?.find((a: any) => a.productId === poItem.productId);
        const landedUnitCost = alloc ? toNumber(alloc.landedUnitCost) : bdtUnitCost;

        itemPayloads.push({
          purchaseItemId: poItem.id,
          productId: poItem.productId,
          quantity: reqItem.quantity,
          unitCost,
          bdtUnitCost,
          landedUnitCost,
          productName: poItem.productName,
          productSku: poItem.productSku,
        });
      }

      const grn = await tx.purchaseReceipt.create({
        data: {
          purchaseOrderId: po.id,
          shipmentId: shipment?.id || null,
          storageLocationId: validated.storageLocationId || po.storageLocationId || null,
          receiptNumber,
          receivedDate: validated.receivedDate ? new Date(validated.receivedDate) : new Date(),
          status: needsApproval ? "PENDING_APPROVAL" : "DRAFT",
          idempotencyKey: validated.idempotencyKey || null,
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
          items: { create: itemPayloads },
        },
        include: { items: true },
      });

      if (needsApproval) {
        await tx.approvalRequest.create({
          data: {
            organizationId: ctx.organizationId,
            entityType: "GRN",
            entityId: grn.id,
            reference: receiptNumber,
            summary: `Goods Receipt ${receiptNumber} for PO ${po.orderNumber} (${itemPayloads.length} item(s))`,
            status: "PENDING",
            requestedBy: ctx.userId,
            events: {
              create: {
                action: "SUBMITTED",
                actorId: ctx.userId,
                note: validated.notes || "Submitted for warehouse receipt confirmation",
              },
            },
          },
        });
        return { receipt: grn, confirmed: false };
      } else {
        const conf = await confirmGoodsReceiptTx(tx, grn.id, ctx.userId, ctx.organizationId);
        return { receipt: conf.receipt, confirmed: true, batches: conf.batches };
      }
    });

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to create goods receipt" }, { status: 400 });
  }
}
