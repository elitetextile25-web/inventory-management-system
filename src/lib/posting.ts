import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/audit";
import {
  addDec,
  allocateCostExact,
  divDec,
  mulDec,
  roundTo,
  subDec,
  sumDec,
  toNumber,
} from "@/lib/decimal";
import { CostAllocationBasis } from "@prisma/client";

/**
 * Computes and persists ShipmentCostAllocation rows for a shipment
 * using exact largest-remainder rounding reconciliation.
 */
export async function recomputeShipmentCostAllocations(
  shipmentId: string,
  basisOverride?: CostAllocationBasis,
  tx?: any
) {
  const db = tx || prisma;
  const shipment = await db.shipment.findUnique({
    where: { id: shipmentId },
    include: {
      items: {
        include: {
          product: { select: { id: true, name: true, weight: true } },
        },
      },
      costs: true,
    },
  });
  if (!shipment) throw new Error("Shipment not found");

  const basis: CostAllocationBasis = basisOverride || shipment.allocationBasis || "VALUE";

  // Sum source costs in BDT by bucket
  let totalFreightBdt = 0;
  let totalCustomsBdt = 0;
  let totalOtherBdt = 0;

  for (const c of shipment.costs) {
    const bdt = toNumber(c.bdtAmount);
    if (c.costType === "SEA_FREIGHT" || c.costType === "AIR_FREIGHT") {
      totalFreightBdt = addDec(totalFreightBdt, bdt);
    } else if (c.costType === "CUSTOMS_DUTY" || c.costType === "CLEARANCE_FEE" || c.costType === "PORT_HANDLING") {
      totalCustomsBdt = addDec(totalCustomsBdt, bdt);
    } else {
      totalOtherBdt = addDec(totalOtherBdt, bdt);
    }
  }

  // Group shipment items by productId
  const byProduct = new Map<
    string,
    {
      productId: string;
      qty: number;
      valueBdt: number;
      weightTotal: number;
    }
  >();

  for (const item of shipment.items) {
    const qty = toNumber(item.shippedQty);
    const unitBdt = toNumber(item.bdtUnitCost);
    const w = toNumber(item.weight ?? item.product?.weight, 1);
    const prev = byProduct.get(item.productId) || {
      productId: item.productId,
      qty: 0,
      valueBdt: 0,
      weightTotal: 0,
    };
    prev.qty = addDec(prev.qty, qty, 4);
    prev.valueBdt = addDec(prev.valueBdt, mulDec(qty, unitBdt, 2), 2);
    prev.weightTotal = addDec(prev.weightTotal, mulDec(qty, w, 4), 4);
    byProduct.set(item.productId, prev);
  }

  const groups = Array.from(byProduct.values());
  if (groups.length === 0) return [];

  const weighted = groups.map((g) => ({
    ...g,
    weight:
      basis === "QUANTITY"
        ? g.qty
        : basis === "WEIGHT"
        ? g.weightTotal
        : g.valueBdt,
  }));

  const freightAlloc = allocateCostExact(totalFreightBdt, weighted, 2);
  const customsAlloc = allocateCostExact(totalCustomsBdt, weighted, 2);
  const otherAlloc = allocateCostExact(totalOtherBdt, weighted, 2);

  await db.shipmentCostAllocation.deleteMany({ where: { shipmentId } });

  const results = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    const fTotal = freightAlloc[i].allocatedTotal;
    const cTotal = customsAlloc[i].allocatedTotal;
    const oTotal = otherAlloc[i].allocatedTotal;
    const totalAlloc = sumDec([fTotal, cTotal, oTotal], 2);

    const bdtPurchaseUnitCost = divDec(g.valueBdt, g.qty, 4);
    const fUnit = divDec(fTotal, g.qty, 4);
    const cUnit = divDec(cTotal, g.qty, 4);
    const oUnit = divDec(oTotal, g.qty, 4);
    const landedUnitCost = roundTo(bdtPurchaseUnitCost + fUnit + cUnit + oUnit, 4);

    const saved = await db.shipmentCostAllocation.create({
      data: {
        shipmentId,
        productId: g.productId,
        allocationBasis: basis,
        basisShare: freightAlloc[i].share,
        allocatedFreightBdt: fTotal,
        allocatedCustomsBdt: cTotal,
        allocatedOtherBdt: oTotal,
        totalAllocatedBdt: totalAlloc,
        allocatedQty: g.qty,
        bdtPurchaseUnitCost,
        landedUnitCost,
      },
    });
    results.push(saved);
  }

  if (basisOverride && basisOverride !== shipment.allocationBasis) {
    await db.shipment.update({
      where: { id: shipmentId },
      data: { allocationBasis: basisOverride },
    });
  }

  return results;
}

/**
 * Confirms a PurchaseReceipt (GRN) atomically inside a Prisma transaction:
 * - Idempotent: if already CONFIRMED, throws conflict or returns existing safely
 * - Creates InventoryBatch per item with full shipment/cost snapshot
 * - Updates PurchaseItem.receivedQty, ShipmentItem.receivedQty, PO status & Shipment status
 * - Increments InventoryBalance (weighted average) + StorageInventoryBalance
 * - Inserts StockMovement + StorageStockMovement
 */
export async function confirmGoodsReceiptTx(
  tx: any,
  receiptId: string,
  actorId: string,
  organizationId: string
) {
  const receipt = await tx.purchaseReceipt.findUnique({
    where: { id: receiptId },
    include: {
      purchaseOrder: {
        include: { items: true },
      },
      shipment: {
        include: {
          items: true,
          costAllocations: true,
        },
      },
      items: true,
    },
  });

  if (!receipt) throw new Error("Goods receipt not found");
  if (receipt.status === "CONFIRMED") {
    return { alreadyConfirmed: true, receipt };
  }
  if (receipt.status === "REJECTED" || receipt.status === "CANCELLED") {
    throw new Error(`Cannot confirm a ${receipt.status.toLowerCase()} goods receipt`);
  }

  const po = receipt.purchaseOrder;
  const shipment = receipt.shipment;
  const storeId = po.storeId;
  const storageLocationId = receipt.storageLocationId || po.storageLocationId || null;

  const allocMap = new Map<string, any>();
  if (shipment?.costAllocations) {
    for (const a of shipment.costAllocations) {
      allocMap.set(a.productId, a);
    }
  }

  // Count existing batches to generate sequential batch numbers
  let batchSeq = await tx.inventoryBatch.count({ where: { organizationId } });

  const createdBatches = [];
  for (const item of receipt.items) {
    const qty = toNumber(item.quantity);
    if (qty <= 0) continue;

    // Enforce remaining receivable cap on PO item
    const poItem = po.items.find(
      (pi: any) =>
        (item.purchaseItemId && pi.id === item.purchaseItemId) ||
        pi.productId === item.productId
    );
    if (poItem) {
      const remainingReceivable = subDec(poItem.quantity, poItem.receivedQty, 4);
      if (qty > remainingReceivable + 0.0001) {
        throw new Error(
          `Cannot receive ${qty} of ${item.productName}: only ${remainingReceivable} remaining receivable on PO ${po.orderNumber}`
        );
      }
      await tx.purchaseItem.update({
        where: { id: poItem.id },
        data: { receivedQty: addDec(poItem.receivedQty, qty, 4) },
      });
    }

    if (shipment) {
      const shipItem = shipment.items.find((si: any) => si.productId === item.productId);
      if (shipItem) {
        const shipRemaining = subDec(shipItem.shippedQty, shipItem.receivedQty, 4);
        if (qty > shipRemaining + 0.0001) {
          throw new Error(
            `Cannot receive ${qty} of ${item.productName}: only ${shipRemaining} shipped & in-transit on shipment ${shipment.shipmentNumber}`
          );
        }
        await tx.shipmentItem.update({
          where: { id: shipItem.id },
          data: { receivedQty: addDec(shipItem.receivedQty, qty, 4) },
        });
      }
    }

    // Determine exchange rate, BDT purchase cost, allocated import costs, and landed cost
    const currency = shipment?.currency || po.currency || "BDT";
    const exchangeRate = toNumber(shipment?.exchangeRate ?? po.exchangeRate, 1);
    const purchaseUnitCost = toNumber(item.unitCost);
    const bdtPurchaseCost =
      item.bdtUnitCost !== null && item.bdtUnitCost !== undefined
        ? toNumber(item.bdtUnitCost)
        : mulDec(purchaseUnitCost, exchangeRate, 4);

    let allocFreightUnit = 0;
    let allocCustomsUnit = 0;
    let allocOtherUnit = 0;
    let landedUnitCost = bdtPurchaseCost;

    const alloc = allocMap.get(item.productId);
    if (alloc && toNumber(alloc.allocatedQty) > 0) {
      allocFreightUnit = divDec(alloc.allocatedFreightBdt, alloc.allocatedQty, 4);
      allocCustomsUnit = divDec(alloc.allocatedCustomsBdt, alloc.allocatedQty, 4);
      allocOtherUnit = divDec(alloc.allocatedOtherBdt, alloc.allocatedQty, 4);
      landedUnitCost = roundTo(
        bdtPurchaseCost + allocFreightUnit + allocCustomsUnit + allocOtherUnit,
        4
      );
    } else if (item.landedUnitCost !== null && item.landedUnitCost !== undefined) {
      landedUnitCost = toNumber(item.landedUnitCost);
    }

    await tx.purchaseReceiptItem.update({
      where: { id: item.id },
      data: {
        bdtUnitCost: bdtPurchaseCost,
        landedUnitCost,
      },
    });

    batchSeq += 1;
    const batchNumber = `LOT-${new Date().getFullYear()}-${String(batchSeq).padStart(5, "0")}`;

    const batch = await tx.inventoryBatch.create({
      data: {
        organizationId,
        storeId,
        storageLocationId,
        productId: item.productId,
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
        shipmentId: shipment?.id || null,
        receiptId: receipt.id,
        batchNumber,
        currency,
        purchaseUnitCost,
        exchangeRate,
        bdtPurchaseCost,
        allocatedFreight: allocFreightUnit,
        allocatedCustoms: allocCustomsUnit,
        allocatedOther: allocOtherUnit,
        landedUnitCost,
        qtyReceived: qty,
        qtySold: 0,
        qtyAdjusted: 0,
        qtyRemaining: qty,
        receivedDate: receipt.receivedDate,
        createdBy: actorId,
      },
    });
    createdBatches.push(batch);

    // Update Store InventoryBalance using weighted average landed cost
    const existingBal = await tx.inventoryBalance.findUnique({
      where: { storeId_productId: { storeId, productId: item.productId } },
    });
    const prevQty = toNumber(existingBal?.quantity, 0);
    const prevAvg = toNumber(existingBal?.averageCost, 0);
    const nextQty = addDec(prevQty, qty, 4);
    const nextAvg =
      nextQty > 0
        ? divDec(
            addDec(mulDec(Math.max(0, prevQty), prevAvg, 4), mulDec(qty, landedUnitCost, 4), 4),
            nextQty,
            4
          )
        : landedUnitCost;

    await tx.inventoryBalance.upsert({
      where: { storeId_productId: { storeId, productId: item.productId } },
      update: {
        quantity: nextQty,
        averageCost: nextAvg,
      },
      create: {
        storeId,
        productId: item.productId,
        quantity: qty,
        averageCost: landedUnitCost,
      },
    });

    await tx.stockMovement.create({
      data: {
        storeId,
        productId: item.productId,
        batchId: batch.id,
        type: "PURCHASE_RECEIPT",
        quantity: qty,
        unitCost: landedUnitCost,
        referenceType: "GOODS_RECEIPT",
        referenceId: receipt.id,
        notes: `GRN ${receipt.receiptNumber} (${batchNumber}) confirmed @ ${landedUnitCost} BDT`,
        createdBy: actorId,
      },
    });

    if (storageLocationId) {
      await tx.storageInventoryBalance.upsert({
        where: {
          storageLocationId_productId: {
            storageLocationId,
            productId: item.productId,
          },
        },
        update: {
          quantity: { increment: qty },
          averageCost: landedUnitCost,
        },
        create: {
          storageLocationId,
          productId: item.productId,
          quantity: qty,
          averageCost: landedUnitCost,
        },
      });

      await tx.storageStockMovement.create({
        data: {
          storageLocationId,
          productId: item.productId,
          batchId: batch.id,
          type: "PURCHASE_RECEIPT",
          quantity: qty,
          unitCost: landedUnitCost,
          referenceType: "GOODS_RECEIPT",
          referenceId: receipt.id,
          notes: `GRN ${receipt.receiptNumber} (${batchNumber}) confirmed`,
          createdBy: actorId,
        },
      });
    }
  }

  // Recompute PO received status
  const updatedPoItems = await tx.purchaseItem.findMany({
    where: { purchaseOrderId: po.id },
  });
  const allPoReceived = updatedPoItems.every(
    (pi: any) => toNumber(pi.receivedQty) >= toNumber(pi.quantity) - 0.0001
  );
  const anyPoReceived = updatedPoItems.some((pi: any) => toNumber(pi.receivedQty) > 0);
  if (anyPoReceived && po.status !== "PAID" && po.status !== "CLOSED") {
    await tx.purchaseOrder.update({
      where: { id: po.id },
      data: { status: allPoReceived ? "RECEIVED" : "PARTIALLY_RECEIVED" },
    });
  }

  // Recompute Shipment received status
  if (shipment) {
    const updatedShipItems = await tx.shipmentItem.findMany({
      where: { shipmentId: shipment.id },
    });
    const allShipRec = updatedShipItems.every(
      (si: any) => toNumber(si.receivedQty) >= toNumber(si.shippedQty) - 0.0001
    );
    const anyShipRec = updatedShipItems.some((si: any) => toNumber(si.receivedQty) > 0);
    if (anyShipRec) {
      await tx.shipment.update({
        where: { id: shipment.id },
        data: { status: allShipRec ? "RECEIVED" : "PARTIALLY_RECEIVED" },
      });
    }
  }

  const confirmedReceipt = await tx.purchaseReceipt.update({
    where: { id: receipt.id },
    data: {
      status: "CONFIRMED",
      approvedBy: actorId,
      approvedAt: new Date(),
    },
  });

  await logAudit(
    {
      organizationId,
      storeId,
      actorId,
      action: "GRN_CONFIRMED",
      entityType: "GOODS_RECEIPT",
      entityId: receipt.id,
      newValues: {
        receiptNumber: receipt.receiptNumber,
        batchesCreated: createdBatches.map((b) => b.batchNumber),
      },
    },
    tx
  );

  return { alreadyConfirmed: false, receipt: confirmedReceipt, batches: createdBatches };
}

/**
 * Allocates sale quantity across eligible batches using FIFO (or LIFO if configured).
 * Returns exact per-batch deductions and total COGS in BDT.
 */
export async function allocateBatchesForSaleTx(
  tx: any,
  opts: {
    organizationId: string;
    storeId: string;
    productId: string;
    productName: string;
    quantity: number;
    fallbackUnitCost: number;
    allowNegativeStock: boolean;
    policy?: "FIFO" | "LIFO";
  }
) {
  const {
    organizationId,
    storeId,
    productId,
    productName,
    quantity,
    fallbackUnitCost,
    allowNegativeStock,
    policy = "FIFO",
  } = opts;

  const balance = await tx.inventoryBalance.findUnique({
    where: { storeId_productId: { storeId, productId } },
  });
  const availableStoreQty = toNumber(balance?.quantity, 0);

  if (!allowNegativeStock && quantity > availableStoreQty + 0.0001) {
    throw new Error(
      `Insufficient available stock for "${productName}": requested ${quantity}, available ${availableStoreQty}. Only confirmed goods receipts add available stock.`
    );
  }

  const batches = await tx.inventoryBatch.findMany({
    where: {
      organizationId,
      storeId,
      productId,
      qtyRemaining: { gt: 0 },
    },
    orderBy: [{ receivedDate: policy === "LIFO" ? "desc" : "asc" }, { createdAt: policy === "LIFO" ? "desc" : "asc" }],
  });

  let remainingToAllocate = quantity;
  const allocations: {
    batchId: string;
    batchNumber: string;
    quantity: number;
    landedUnitCost: number;
    totalCost: number;
  }[] = [];

  for (const batch of batches) {
    if (remainingToAllocate <= 0) break;
    const availInBatch = toNumber(batch.qtyRemaining);
    if (availInBatch <= 0) continue;

    const take = Math.min(remainingToAllocate, availInBatch);
    const landedCost = toNumber(batch.landedUnitCost);
    const totalCost = mulDec(take, landedCost, 2);

    await tx.inventoryBatch.update({
      where: { id: batch.id },
      data: {
        qtySold: addDec(batch.qtySold, take, 4),
        qtyRemaining: subDec(batch.qtyRemaining, take, 4),
      },
    });

    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      quantity: take,
      landedUnitCost: landedCost,
      totalCost,
    });

    remainingToAllocate = subDec(remainingToAllocate, take, 4);
  }

  // If stock existed via legacy opening balance without batch rows, calculate remaining COGS from store averageCost/fallback
  const unbatchedQty = Math.max(0, remainingToAllocate);
  const unbatchedUnitCost = toNumber(balance?.averageCost, fallbackUnitCost);
  const unbatchedCost = mulDec(unbatchedQty, unbatchedUnitCost, 2);
  const cogsTotal = addDec(
    sumDec(allocations.map((a) => a.totalCost), 2),
    unbatchedCost,
    2
  );
  const effectiveUnitCost = quantity > 0 ? divDec(cogsTotal, quantity, 4) : fallbackUnitCost;

  return {
    allocations,
    cogsTotal,
    effectiveUnitCost,
  };
}
