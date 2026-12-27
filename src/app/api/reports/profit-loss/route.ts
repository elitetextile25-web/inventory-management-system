import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { addDec, divDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";

export async function GET(req: Request) {
  const authRes = await requirePermission("profit_loss", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const period = (searchParams.get("period") || "MONTHLY").toUpperCase(); // DAILY | MONTHLY | YEARLY | CUSTOM
  const now = new Date();

  let fromStr = searchParams.get("from");
  let toStr = searchParams.get("to") || now.toISOString().slice(0, 10);

  if (!fromStr) {
    if (period === "DAILY") {
      fromStr = toStr;
    } else if (period === "YEARLY") {
      fromStr = `${now.getUTCFullYear()}-01-01`;
    } else {
      fromStr = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
    }
  }

  const fromDate = new Date(`${fromStr}T00:00:00.000Z`);
  const toDate = new Date(`${toStr}T23:59:59.999Z`);

  const [sales, returns, expenses, collections] = await Promise.all([
    prisma.sales.findMany({
      where: {
        store: { organizationId: ctx.organizationId },
        status: { in: ["CONFIRMED", "PARTIALLY_PAID", "PAID", "COMPLETED"] },
        saleDate: { gte: fromDate, lte: toDate },
      },
      include: {
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true } },
            batchAllocations: true,
          },
        },
      },
    }),
    prisma.saleReturn.findMany({
      where: {
        sale: { store: { organizationId: ctx.organizationId } },
        status: { in: ["CONFIRMED", "REFUNDED", "PARTIALLY_REFUNDED"] },
        returnDate: { gte: fromDate, lte: toDate },
      },
      include: { items: true },
    }),
    prisma.expense.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: { in: ["PAID", "APPROVED"] },
        expenseDate: { gte: fromDate, lte: toDate },
      },
      include: { category: { select: { name: true } } },
    }),
    prisma.payment.aggregate({
      where: {
        organizationId: ctx.organizationId,
        type: "SALE_PAYMENT",
        status: "COMPLETED",
        paymentDate: { gte: fromDate, lte: toDate },
      },
      _sum: { bdtAmount: true, amount: true },
    }),
  ]);

  const grossSales = sumDec(sales.map((s) => s.subtotal), 2);
  const discounts = sumDec(sales.map((s) => s.discountAmount), 2);
  const returnCredits = sumDec(returns.map((r) => r.totalAmount), 2);
  const netRevenue = Math.max(0, subDec(sumDec(sales.map((s) => s.grandTotal), 2), returnCredits, 2));

  // Product-wise COGS & profit strictly from batch allocations (fallback only to item.unitCost if legacy pre-batch sale)
  const productMap = new Map<
    string,
    {
      productId: string;
      name: string;
      sku: string;
      qtySold: number;
      revenue: number;
      cogs: number;
    }
  >();

  let totalCogs = 0;

  for (const s of sales) {
    for (const item of s.items) {
      const qty = toNumber(item.quantity);
      const rev = toNumber(item.lineTotal);
      let itemCogs = 0;

      if (item.batchAllocations && item.batchAllocations.length > 0) {
        itemCogs = sumDec(item.batchAllocations.map((a) => a.totalCost), 2);
      } else if (toNumber(item.cogsTotal) > 0) {
        itemCogs = toNumber(item.cogsTotal);
      } else {
        itemCogs = mulDec(qty, item.unitCost, 2);
      }

      totalCogs = addDec(totalCogs, itemCogs, 2);

      const prev = productMap.get(item.productId) || {
        productId: item.productId,
        name: item.product?.name || item.productName,
        sku: item.product?.sku || item.productSku,
        qtySold: 0,
        revenue: 0,
        cogs: 0,
      };
      prev.qtySold = addDec(prev.qtySold, qty, 4);
      prev.revenue = addDec(prev.revenue, rev, 2);
      prev.cogs = addDec(prev.cogs, itemCogs, 2);
      productMap.set(item.productId, prev);
    }
  }

  const productBreakdown = Array.from(productMap.values())
    .map((p) => {
      const avgLandedCost = divDec(p.cogs, p.qtySold, 2);
      const avgSellingPrice = divDec(p.revenue, p.qtySold, 2);
      const grossProfit = subDec(p.revenue, p.cogs, 2);
      const marginPct = p.revenue > 0 ? divDec(mulDec(grossProfit, 100, 2), p.revenue, 1) : 0;
      return { ...p, avgLandedCost, avgSellingPrice, grossProfit, marginPct };
    })
    .sort((a, b) => b.grossProfit - a.grossProfit);

  const expenseByCategory: Record<string, number> = {};
  let totalExpenses = 0;
  for (const exp of expenses) {
    const cat = exp.category?.name || "General Expenses";
    const amt = toNumber(exp.amount);
    expenseByCategory[cat] = addDec(expenseByCategory[cat] || 0, amt, 2);
    totalExpenses = addDec(totalExpenses, amt, 2);
  }

  const grossProfit = subDec(netRevenue, totalCogs, 2);
  const netProfit = subDec(grossProfit, totalExpenses, 2);
  const grossMarginPct = netRevenue > 0 ? divDec(mulDec(grossProfit, 100, 2), netRevenue, 1) : 0;
  const netMarginPct = netRevenue > 0 ? divDec(mulDec(netProfit, 100, 2), netRevenue, 1) : 0;

  return NextResponse.json({
    period,
    fromDate: fromStr,
    toDate: toStr,
    currency: "BDT",
    accountingBasis: "Accrual Revenue (Confirmed Sales net of Returns) · Batch/Lot FIFO COGS · Paid/Approved Operating Expenses",
    summary: {
      grossSales,
      discounts,
      returnCredits,
      netRevenue,
      totalCogs,
      grossProfit,
      grossMarginPct,
      totalExpenses,
      netProfit,
      netMarginPct,
      cashCollectedMemo: toNumber(collections._sum.bdtAmount ?? collections._sum.amount),
    },
    expenseByCategory,
    productBreakdown,
  });
}
