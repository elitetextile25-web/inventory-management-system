import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const ReconcileSchema = z.object({
  reconcileDate: z.string().min(1),
  storageLocationId: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        openingQty: z.coerce.number(),
        receivedQty: z.coerce.number(),
        soldQty: z.coerce.number(),
        returnedQty: z.coerce.number(),
        adjustedQty: z.coerce.number(),
        expectedClosingQty: z.coerce.number(),
        physicalQty: z.coerce.number().min(0),
        reason: z.string().optional().nullable(),
      })
    )
    .min(1),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("reconciliation", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const dateStr = searchParams.get("date") || new Date().toISOString().slice(0, 10);
  const preview = searchParams.get("preview") === "true";

  if (preview) {
    const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
    const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);

    const [products, movements] = await Promise.all([
      prisma.product.findMany({
        where: { organizationId: ctx.organizationId, status: "ACTIVE" },
        include: {
          unit: { select: { abbreviation: true } },
          inventoryBalances: { where: { storeId: ctx.storeId }, select: { quantity: true } },
        },
        orderBy: { name: "asc" },
      }),
      prisma.stockMovement.findMany({
        where: { storeId: ctx.storeId, createdAt: { lte: dayEnd } },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const IN_TYPES = new Set(["OPENING", "PURCHASE_RECEIPT", "SALE_RETURN", "ADJUSTMENT_IN", "TRANSFER_IN"]);
    const OUT_TYPES = new Set(["SALE", "PURCHASE_RETURN", "ADJUSTMENT_OUT", "TRANSFER_OUT"]);

    const rows = products.map((p) => {
      let openingQty = 0;
      let receivedQty = 0;
      let soldQty = 0;
      let returnedQty = 0;
      let adjustedQty = 0;

      for (const m of movements) {
        if (m.productId !== p.id) continue;
        const q = toNumber(m.quantity);
        if (m.createdAt < dayStart) {
          if (IN_TYPES.has(m.type)) openingQty = addDec(openingQty, q, 4);
          else if (OUT_TYPES.has(m.type)) openingQty = subDec(openingQty, q, 4);
          else if (m.type === "STOCK_COUNT") openingQty = addDec(openingQty, q, 4);
        } else {
          if (m.type === "PURCHASE_RECEIPT" || m.type === "TRANSFER_IN" || m.type === "OPENING") {
            receivedQty = addDec(receivedQty, q, 4);
          } else if (m.type === "SALE") {
            soldQty = addDec(soldQty, q, 4);
          } else if (m.type === "SALE_RETURN") {
            returnedQty = addDec(returnedQty, q, 4);
          } else if (m.type === "PURCHASE_RETURN" || m.type === "TRANSFER_OUT") {
            soldQty = addDec(soldQty, q, 4);
          } else if (m.type === "ADJUSTMENT_IN") {
            adjustedQty = addDec(adjustedQty, q, 4);
          } else if (m.type === "ADJUSTMENT_OUT") {
            adjustedQty = subDec(adjustedQty, q, 4);
          }
        }
      }

      // If no movement history exists yet, reconcile against current stored balance cleanly
      const currentBal = toNumber(p.inventoryBalances[0]?.quantity, 0);
      if (openingQty === 0 && receivedQty === 0 && soldQty === 0 && returnedQty === 0 && adjustedQty === 0 && currentBal !== 0) {
        openingQty = currentBal;
      }

      const expectedClosingQty = addDec(
        subDec(addDec(openingQty, receivedQty, 4), soldQty, 4),
        addDec(returnedQty, adjustedQty, 4),
        4
      );

      return {
        productId: p.id,
        productName: p.name,
        sku: p.sku,
        unit: p.unit?.abbreviation || "Pcs",
        openingQty,
        receivedQty,
        soldQty,
        returnedQty,
        adjustedQty,
        expectedClosingQty,
        physicalQty: expectedClosingQty,
      };
    });

    return NextResponse.json({ previewDate: dateStr, rows });
  }

  const reconciliations = await prisma.stockReconciliation.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      items: {
        include: { product: { select: { name: true, sku: true, unit: { select: { abbreviation: true } } } } },
      },
      storageLocation: { select: { name: true, code: true } },
    },
    orderBy: [{ reconcileDate: "desc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({ data: reconciliations });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("reconciliation", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = ReconcileSchema.parse(body);

    for (const item of validated.items) {
      const variance = subDec(item.physicalQty, item.expectedClosingQty, 4);
      if (variance !== 0 && (!item.reason || !item.reason.trim())) {
        return NextResponse.json(
          { error: "A discrepancy reason is required whenever physical count differs from software stock." },
          { status: 400 }
        );
      }
    }

    const rec = await prisma.$transaction(async (tx) => {
      const count = await tx.stockReconciliation.count({ where: { organizationId: ctx.organizationId } });
      const reference = `REC-${validated.reconcileDate.replace(/-/g, "")}-${String(count + 1).padStart(3, "0")}`;

      const created = await tx.stockReconciliation.create({
        data: {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          storageLocationId: validated.storageLocationId || null,
          reference,
          reconcileDate: new Date(`${validated.reconcileDate}T00:00:00.000Z`),
          status: "PENDING_APPROVAL",
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
          items: {
            create: validated.items.map((i) => ({
              productId: i.productId,
              openingQty: i.openingQty,
              receivedQty: i.receivedQty,
              soldQty: i.soldQty,
              returnedQty: i.returnedQty,
              adjustedQty: i.adjustedQty,
              expectedClosingQty: i.expectedClosingQty,
              physicalQty: i.physicalQty,
              varianceQty: subDec(i.physicalQty, i.expectedClosingQty, 4),
              reason: i.reason?.trim() || null,
            })),
          },
        },
        include: { items: true },
      });

      await tx.approvalRequest.create({
        data: {
          organizationId: ctx.organizationId,
          entityType: "RECONCILIATION",
          entityId: created.id,
          reference,
          summary: `Daily Stock Reconciliation ${reference} for ${validated.reconcileDate}`,
          status: "PENDING",
          requestedBy: ctx.userId,
          events: {
            create: {
              action: "SUBMITTED",
              actorId: ctx.userId,
              note: validated.notes || "Physical count submitted for reconciliation approval",
            },
          },
        },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "STOCK_RECONCILIATION_SUBMITTED",
          entityType: "STOCK_RECONCILIATION",
          entityId: created.id,
          newValues: { reference, reconcileDate: validated.reconcileDate },
        },
        tx
      );

      return created;
    });

    // Does NOT silently alter stock; waits for explicit approval via /api/reconciliations/[id]
    return NextResponse.json({ success: true, data: rec }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to save reconciliation" }, { status: 400 });
  }
}
