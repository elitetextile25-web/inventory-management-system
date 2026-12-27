import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { checkPermissionInSession, getAuthContext } from "@/lib/rbac";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { DashboardClient } from "@/components/dashboard/dashboard-client";
import { serializeData } from "@/lib/utils";

async function getDashboardData(
  storeId: string,
  organizationId: string,
  canViewProfit: boolean,
  fromStr?: string,
  toStr?: string
) {
  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfPeriod = fromStr
    ? new Date(`${fromStr}T00:00:00.000Z`)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const endOfPeriod = toStr
    ? new Date(`${toStr}T23:59:59.999Z`)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));

  const [
    salesToday,
    collectionsToday,
    expensesToday,
    salesPeriod,
    expensesPeriod,
    openSalesAll,
    customersOpening,
    openPOsAll,
    suppliersAll,
    batchesInStock,
    invBalances,
    shipmentsActive,
    pendingGrns,
    pendingApprovals,
    lowStockProducts,
    recentSales,
    monthlySalesTrend,
    currentRmbRate,
  ] = await Promise.all([
    prisma.sales.aggregate({
      where: {
        storeId,
        saleDate: { gte: startOfToday },
        status: { in: ["CONFIRMED", "PARTIALLY_PAID", "PAID", "COMPLETED"] },
      },
      _sum: { grandTotal: true },
      _count: true,
    }),
    prisma.payment.aggregate({
      where: {
        organizationId,
        type: "SALE_PAYMENT",
        status: "COMPLETED",
        paymentDate: { gte: startOfToday },
      },
      _sum: { bdtAmount: true, amount: true },
    }),
    prisma.expense.aggregate({
      where: {
        organizationId,
        status: { in: ["PAID", "APPROVED"] },
        expenseDate: { gte: startOfToday },
      },
      _sum: { amount: true },
    }),
    prisma.sales.aggregate({
      where: {
        storeId,
        saleDate: { gte: startOfPeriod, lte: endOfPeriod },
        status: { in: ["CONFIRMED", "PARTIALLY_PAID", "PAID", "COMPLETED"] },
      },
      _sum: { grandTotal: true, cogsTotal: true },
    }),
    prisma.expense.aggregate({
      where: {
        organizationId,
        status: { in: ["PAID", "APPROVED"] },
        expenseDate: { gte: startOfPeriod, lte: endOfPeriod },
      },
      _sum: { amount: true },
    }),
    prisma.sales.findMany({
      where: {
        store: { organizationId },
        status: { in: ["CONFIRMED", "PARTIALLY_PAID"] },
        dueAmount: { gt: 0 },
      },
      select: { dueAmount: true, saleDate: true },
    }),
    prisma.customer.aggregate({
      where: { organizationId, isArchived: false },
      _sum: { openingBalance: true },
    }),
    prisma.purchaseOrder.findMany({
      where: {
        store: { organizationId },
        status: { notIn: ["DRAFT", "CANCELLED"] },
        dueAmount: { gt: 0 },
      },
      select: { currency: true, dueAmount: true, orderDate: true },
    }),
    prisma.supplier.findMany({
      where: { organizationId, isArchived: false },
      select: { currency: true, openingBalance: true },
    }),
    prisma.inventoryBatch.findMany({
      where: { organizationId, qtyRemaining: { gt: 0 } },
      select: { qtyRemaining: true, landedUnitCost: true },
    }),
    prisma.inventoryBalance.findMany({
      where: { storeId, quantity: { gt: 0 } },
      select: { quantity: true, averageCost: true },
    }),
    prisma.shipment.findMany({
      where: {
        organizationId,
        status: { notIn: ["RECEIVED", "CANCELLED"] },
      },
      include: { items: { select: { shippedQty: true, receivedQty: true } } },
    }),
    prisma.purchaseReceipt.count({
      where: {
        purchaseOrder: { store: { organizationId } },
        status: { in: ["DRAFT", "PENDING_APPROVAL"] },
      },
    }),
    prisma.approvalRequest.count({
      where: { organizationId, status: "PENDING" },
    }),
    prisma.$queryRaw<{ id: string; name: string; sku: string; quantity: number; minimumStock: number }[]>`
      SELECT p.id, p.name, p.sku, COALESCE(ib.quantity, 0)::float as quantity, p."minimumStock"::float
      FROM products p
      LEFT JOIN inventory_balances ib ON ib."productId" = p.id AND ib."storeId" = ${storeId}
      WHERE p."organizationId" = ${organizationId}
        AND p.status = 'ACTIVE'
        AND COALESCE(ib.quantity, 0) <= p."minimumStock"
        AND p."minimumStock" > 0
      ORDER BY quantity ASC
      LIMIT 10
    `,
    prisma.sales.findMany({
      where: { storeId, status: { notIn: ["VOIDED"] } },
      orderBy: { saleDate: "desc" },
      take: 8,
      select: {
        id: true,
        invoiceNumber: true,
        saleDate: true,
        grandTotal: true,
        paidAmount: true,
        status: true,
        customer: { select: { name: true } },
      },
    }),
    prisma.$queryRaw<{ month: string; sales: number; purchases: number }[]>`
      SELECT
        TO_CHAR(DATE_TRUNC('month', s."saleDate"), 'Mon') as month,
        COALESCE(SUM(s."grandTotal"), 0)::float as sales,
        0::float as purchases
      FROM sales s
      WHERE s."storeId" = ${storeId}
        AND s."saleDate" >= NOW() - INTERVAL '6 months'
        AND s.status IN ('CONFIRMED','PARTIALLY_PAID','PAID','COMPLETED')
      GROUP BY DATE_TRUNC('month', s."saleDate")
      ORDER BY DATE_TRUNC('month', s."saleDate") ASC
    `,
    getDefaultRmbToBdtRate(organizationId),
  ]);

  // Customer market due + overdue (>30d)
  const ms30 = 30 * 24 * 60 * 60 * 1000;
  const marketDue = addDec(
    sumDec(openSalesAll.map((s) => s.dueAmount)),
    toNumber(customersOpening._sum.openingBalance)
  );
  const overdueCustomerDue = sumDec(
    openSalesAll
      .filter((s) => now.getTime() - s.saleDate.getTime() > ms30)
      .map((s) => s.dueAmount)
  );

  // Separate RMB & BDT supplier payables
  const supplierDueRmb = addDec(
    sumDec(openPOsAll.filter((p) => (p.currency || "BDT") === "RMB").map((p) => p.dueAmount)),
    sumDec(suppliersAll.filter((s) => (s.currency || "BDT") === "RMB").map((s) => s.openingBalance))
  );
  const supplierDueBdt = addDec(
    sumDec(openPOsAll.filter((p) => (p.currency || "BDT") === "BDT").map((p) => p.dueAmount)),
    sumDec(suppliersAll.filter((s) => (s.currency || "BDT") === "BDT").map((s) => s.openingBalance))
  );
  const overdueSupplierCount = openPOsAll.filter(
    (p) => now.getTime() - p.orderDate.getTime() > ms30
  ).length;

  // Real available stock qty & landed valuation
  const availableStockQty = sumDec(invBalances.map((b) => b.quantity), 2);
  const availableStockValue =
    batchesInStock.length > 0
      ? sumDec(batchesInStock.map((b) => mulDec(b.qtyRemaining, b.landedUnitCost, 2)), 2)
      : sumDec(invBalances.map((b) => mulDec(b.quantity, b.averageCost, 2)), 2);

  // In-transit quantity from active shipments
  const inTransitQty = sumDec(
    shipmentsActive.flatMap((sh) =>
      sh.items.map((i) => Math.max(0, subDec(i.shippedQty, i.receivedQty, 4)))
    ),
    2
  );

  const shipmentByStatus: Record<string, number> = {};
  for (const sh of shipmentsActive) {
    shipmentByStatus[sh.status] = (shipmentByStatus[sh.status] || 0) + 1;
  }

  const periodSalesTotal = toNumber(salesPeriod._sum.grandTotal);
  const periodCogsTotal = toNumber(salesPeriod._sum.cogsTotal);
  const periodExpensesTotal = toNumber(expensesPeriod._sum.amount);
  const grossProfit = canViewProfit ? subDec(periodSalesTotal, periodCogsTotal, 2) : null;
  const netProfit = canViewProfit && grossProfit !== null ? subDec(grossProfit, periodExpensesTotal, 2) : null;

  return {
    canViewProfit,
    currentRmbRate,
    kpis: {
      marketDue,
      overdueCustomerDue,
      supplierDueRmb,
      supplierDueBdt,
      overdueSupplierCount,
      availableStockQty,
      availableStockValue: canViewProfit ? availableStockValue : null,
      inTransitQty,
      activeShipmentsCount: shipmentsActive.length,
      pendingGrns,
      pendingApprovals,
      salesToday: toNumber(salesToday._sum.grandTotal),
      salesTodayCount: salesToday._count,
      collectionsToday: toNumber(collectionsToday._sum.bdtAmount ?? collectionsToday._sum.amount),
      expensesToday: toNumber(expensesToday._sum.amount),
      periodSalesTotal,
      periodExpensesTotal,
      grossProfit,
      netProfit,
    },
    shipmentByStatus,
    lowStockProducts,
    recentSales,
    monthlySalesTrend,
  };
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const ctx = await getAuthContext();
  if (!ctx) return null;
  const sp = await searchParams;

  const canViewProfit = checkPermissionInSession(ctx, "profit_loss", "view");
  const rawData = await getDashboardData(
    ctx.storeId,
    ctx.organizationId,
    canViewProfit,
    sp.from,
    sp.to
  );

  return (
    <DashboardClient
      data={serializeData(rawData)}
      initialFrom={sp.from || ""}
      initialTo={sp.to || ""}
    />
  );
}
