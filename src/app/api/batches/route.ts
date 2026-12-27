import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { mulDec, toNumber } from "@/lib/decimal";

export async function GET(req: Request) {
  const authRes = await requirePermission("batches", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const productId = searchParams.get("productId");
  const inStockOnly = searchParams.get("inStockOnly") === "true";

  const where: any = { organizationId: ctx.organizationId };
  if (productId) where.productId = productId;
  if (inStockOnly) where.qtyRemaining = { gt: 0 };

  const batches = await prisma.inventoryBatch.findMany({
    where,
    include: {
      product: {
        select: { id: true, name: true, sku: true, productCode: true, unit: { select: { abbreviation: true } } },
      },
      supplier: { select: { id: true, name: true, currency: true } },
      purchaseOrder: { select: { id: true, orderNumber: true } },
      shipment: { select: { id: true, shipmentNumber: true, freightMode: true } },
      receipt: { select: { id: true, receiptNumber: true } },
      storageLocation: { select: { id: true, name: true, code: true } },
    },
    orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }],
  });

  const enriched = batches.map((b) => ({
    ...b,
    purchaseUnitCost: toNumber(b.purchaseUnitCost),
    exchangeRate: toNumber(b.exchangeRate),
    bdtPurchaseCost: toNumber(b.bdtPurchaseCost),
    allocatedFreight: toNumber(b.allocatedFreight),
    allocatedCustoms: toNumber(b.allocatedCustoms),
    allocatedOther: toNumber(b.allocatedOther),
    landedUnitCost: toNumber(b.landedUnitCost),
    qtyReceived: toNumber(b.qtyReceived),
    qtySold: toNumber(b.qtySold),
    qtyAdjusted: toNumber(b.qtyAdjusted),
    qtyRemaining: toNumber(b.qtyRemaining),
    remainingValueBdt: mulDec(b.qtyRemaining, b.landedUnitCost, 2),
  }));

  return NextResponse.json({ data: enriched });
}
