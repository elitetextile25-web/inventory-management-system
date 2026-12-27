import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CreateShipmentSchema = z.object({
  purchaseOrderId: z.string().min(1, "Purchase order is required"),
  shipmentNumber: z.string().optional(),
  challanRef: z.string().optional().nullable(),
  freightMode: z.enum(["SEA", "AIR", "LAND", "LOCAL"]).default("SEA"),
  status: z
    .enum([
      "PENDING",
      "SHIPPED_BY_SUPPLIER",
      "IN_TRANSIT",
      "ARRIVED_AT_PORT",
      "CUSTOMS_CLEARED",
      "CANCELLED",
    ])
    .default("SHIPPED_BY_SUPPLIER"),
  shippedDate: z.string().optional().nullable(),
  expectedArrivalDate: z.string().optional().nullable(),
  allocationBasis: z.enum(["VALUE", "QUANTITY", "WEIGHT"]).default("VALUE"),
  exchangeRate: z.coerce.number().positive().optional(),
  remarks: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        purchaseItemId: z.string().min(1),
        shippedQty: z.coerce.number().positive(),
        weight: z.coerce.number().min(0).optional().nullable(),
      })
    )
    .min(1, "Select at least one item to ship"),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("shipments", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const mode = searchParams.get("freightMode");

  const where: any = { organizationId: ctx.organizationId };
  if (status && status !== "ALL") where.status = status;
  if (mode && mode !== "ALL") where.freightMode = mode;

  const shipments = await prisma.shipment.findMany({
    where,
    include: {
      supplier: { select: { id: true, name: true, currency: true, country: true } },
      purchaseOrder: {
        select: { id: true, orderNumber: true, currency: true, exchangeRate: true, status: true },
      },
      items: {
        include: {
          product: { select: { id: true, name: true, sku: true, unit: { select: { abbreviation: true } } } },
          purchaseItem: { select: { quantity: true, shippedQty: true, receivedQty: true } },
        },
      },
      costs: true,
      costAllocations: true,
      _count: { select: { receipts: true, batches: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const enriched = shipments.map((s) => {
    const shippedTotal = s.items.reduce((sum, i) => addDec(sum, i.shippedQty, 4), 0);
    const receivedTotal = s.items.reduce((sum, i) => addDec(sum, i.receivedQty, 4), 0);
    const inTransitTotal = s.status === "CANCELLED" ? 0 : Math.max(0, subDec(shippedTotal, receivedTotal, 4));
    const totalCostBdt = s.costs.reduce((sum, c) => addDec(sum, c.bdtAmount, 2), 0);
    return {
      ...s,
      shippedTotal,
      receivedTotal,
      inTransitTotal,
      totalCostBdt,
    };
  });

  return NextResponse.json({ data: enriched });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("shipments", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CreateShipmentSchema.parse(body);

    const po = await prisma.purchaseOrder.findFirst({
      where: { id: validated.purchaseOrderId, store: { organizationId: ctx.organizationId } },
      include: { items: true, supplier: true },
    });
    if (!po) return NextResponse.json({ error: "Purchase order not found" }, { status: 404 });
    if (po.status === "DRAFT" || po.status === "CANCELLED") {
      return NextResponse.json({ error: `Cannot ship a ${po.status} purchase order` }, { status: 400 });
    }

    const currency = po.currency || po.supplier?.currency || "BDT";
    const defaultRate = currency === "RMB" ? await getDefaultRmbToBdtRate(ctx.organizationId) : 1;
    const rate = currency === "RMB" ? toNumber(validated.exchangeRate ?? po.exchangeRate, defaultRate) : 1;

    const shipment = await prisma.$transaction(async (tx) => {
      const count = await tx.shipment.count({ where: { organizationId: ctx.organizationId } });
      const shipmentNumber =
        validated.shipmentNumber?.trim() ||
        `SHP-${validated.freightMode}-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      const shipmentItemsPayload = [];

      for (const reqItem of validated.items) {
        const poItem = po.items.find((i) => i.id === reqItem.purchaseItemId);
        if (!poItem) throw new Error("Purchase item not found in this PO");

        const remainingUnshipped = subDec(poItem.quantity, poItem.shippedQty, 4);
        if (reqItem.shippedQty > remainingUnshipped + 0.0001) {
          throw new Error(
            `Cannot ship ${reqItem.shippedQty} of ${poItem.productName}: only ${remainingUnshipped} unshipped remaining on PO ${po.orderNumber}`
          );
        }

        await tx.purchaseItem.update({
          where: { id: poItem.id },
          data: { shippedQty: addDec(poItem.shippedQty, reqItem.shippedQty, 4) },
        });

        const unitCost = toNumber(poItem.unitCost);
        const bdtUnitCost =
          poItem.bdtUnitCost !== null && poItem.bdtUnitCost !== undefined
            ? toNumber(poItem.bdtUnitCost)
            : mulDec(unitCost, rate, 4);

        shipmentItemsPayload.push({
          purchaseItemId: poItem.id,
          productId: poItem.productId,
          shippedQty: reqItem.shippedQty,
          receivedQty: 0,
          unitCost,
          bdtUnitCost,
          weight: reqItem.weight ?? poItem.weight ?? null,
        });
      }

      const created = await tx.shipment.create({
        data: {
          organizationId: ctx.organizationId,
          purchaseOrderId: po.id,
          supplierId: po.supplierId,
          shipmentNumber,
          challanRef: validated.challanRef?.trim() || null,
          freightMode: validated.freightMode,
          status: validated.status,
          shippedDate: validated.shippedDate ? new Date(validated.shippedDate) : new Date(),
          expectedArrivalDate: validated.expectedArrivalDate
            ? new Date(validated.expectedArrivalDate)
            : null,
          allocationBasis: validated.allocationBasis,
          currency,
          exchangeRate: rate,
          remarks: validated.remarks?.trim() || null,
          createdBy: ctx.userId,
          items: { create: shipmentItemsPayload },
        },
        include: { items: true, supplier: true, purchaseOrder: true },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "SHIPMENT_CREATED",
          entityType: "SHIPMENT",
          entityId: created.id,
          newValues: {
            shipmentNumber: created.shipmentNumber,
            freightMode: created.freightMode,
            poNumber: po.orderNumber,
          },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: shipment }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to create shipment" }, { status: 400 });
  }
}
