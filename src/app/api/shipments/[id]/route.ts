import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { recomputeShipmentCostAllocations } from "@/lib/posting";
import { mulDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const AddCostSchema = z.object({
  costType: z.enum([
    "SEA_FREIGHT",
    "AIR_FREIGHT",
    "CUSTOMS_DUTY",
    "CLEARANCE_FEE",
    "PORT_HANDLING",
    "TRANSPORT",
    "OTHER",
  ]),
  description: z.string().optional().nullable(),
  currency: z.enum(["BDT", "RMB"]).default("BDT"),
  exchangeRate: z.coerce.number().positive().default(1),
  amount: z.coerce.number().positive("Cost amount must be positive"),
  allocationBasis: z.enum(["VALUE", "QUANTITY", "WEIGHT"]).optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("shipments", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  const shipment = await prisma.shipment.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      supplier: true,
      purchaseOrder: { include: { items: true } },
      items: { include: { product: { include: { unit: true } } } },
      costs: { orderBy: { createdAt: "desc" } },
      costAllocations: true,
      receipts: { orderBy: { receivedDate: "desc" } },
      batches: true,
    },
  });

  if (!shipment) {
    return NextResponse.json({ error: "Shipment not found" }, { status: 404 });
  }

  return NextResponse.json({ data: shipment });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("shipments", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const existing = await prisma.shipment.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) return NextResponse.json({ error: "Shipment not found" }, { status: 404 });

    const body = await req.json();

    const updated = await prisma.$transaction(async (tx) => {
      const shp = await tx.shipment.update({
        where: { id },
        data: {
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.challanRef !== undefined ? { challanRef: body.challanRef } : {}),
          ...(body.expectedArrivalDate !== undefined
            ? { expectedArrivalDate: body.expectedArrivalDate ? new Date(body.expectedArrivalDate) : null }
            : {}),
          ...(body.arrivedDate !== undefined
            ? { arrivedDate: body.arrivedDate ? new Date(body.arrivedDate) : null }
            : {}),
          ...(body.remarks !== undefined ? { remarks: body.remarks } : {}),
          ...(body.allocationBasis !== undefined ? { allocationBasis: body.allocationBasis } : {}),
        },
      });

      if (body.allocationBasis !== undefined) {
        await recomputeShipmentCostAllocations(id, body.allocationBasis, tx);
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "SHIPMENT_UPDATED",
          entityType: "SHIPMENT",
          entityId: id,
          oldValues: { status: existing.status, allocationBasis: existing.allocationBasis },
          newValues: { status: shp.status, allocationBasis: shp.allocationBasis },
        },
        tx
      );

      return shp;
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Failed to update shipment" }, { status: 400 });
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("shipment_costing", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const shipment = await prisma.shipment.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: { batches: { select: { id: true } } },
    });
    if (!shipment) return NextResponse.json({ error: "Shipment not found" }, { status: 404 });

    if (shipment.batches.length > 0) {
      return NextResponse.json(
        {
          error:
            "This shipment already has confirmed inventory batches closed at prior landed cost. Create a cost revaluation adjustment instead of mutating closed batch costs.",
        },
        { status: 409 }
      );
    }

    const body = await req.json();
    const validated = AddCostSchema.parse(body);
    const rate = validated.currency === "RMB" ? toNumber(validated.exchangeRate, 17) : 1;
    const bdtAmount = mulDec(validated.amount, rate, 2);

    const result = await prisma.$transaction(async (tx) => {
      const costRow = await tx.shipmentCost.create({
        data: {
          shipmentId: id,
          costType: validated.costType,
          description: validated.description?.trim() || null,
          currency: validated.currency,
          exchangeRate: rate,
          amount: validated.amount,
          bdtAmount,
          createdBy: ctx.userId,
        },
      });

      const allocations = await recomputeShipmentCostAllocations(
        id,
        validated.allocationBasis,
        tx
      );

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "SHIPMENT_COST_ADDED",
          entityType: "SHIPMENT",
          entityId: id,
          newValues: {
            costType: validated.costType,
            amount: validated.amount,
            currency: validated.currency,
            bdtAmount,
          },
        },
        tx
      );

      return { costRow, allocations };
    });

    return NextResponse.json({ success: true, data: result }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to add shipment cost" }, { status: 400 });
  }
}
