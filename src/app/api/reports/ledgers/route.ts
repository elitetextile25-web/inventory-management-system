import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";

export async function GET(req: Request) {
  const authRes = await requirePermission("reports", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "CLIENT_TOP";
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  const dateFilter: any = {};
  if (from) dateFilter.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) dateFilter.lte = new Date(`${to}T23:59:59.999Z`);
  const hasDate = Boolean(from || to);

  const generatedAt = new Date().toISOString();

  if (type === "CLIENT_TOP") {
    const customers = await prisma.customer.findMany({
      where: { organizationId: ctx.organizationId, isArchived: false },
      include: {
        sales: {
          where: { status: { notIn: ["DRAFT", "VOIDED"] }, ...(hasDate ? { saleDate: dateFilter } : {}) },
          select: { grandTotal: true, dueAmount: true },
        },
        payments: {
          where: { status: "COMPLETED", type: "SALE_PAYMENT", ...(hasDate ? { paymentDate: dateFilter } : {}) },
          select: { amount: true },
        },
      },
    });
    const rows = customers
      .map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone || "—",
        billed: sumDec(c.sales.map((s) => s.grandTotal)),
        collected: sumDec(c.payments.map((p) => p.amount)),
        due: addDec(c.openingBalance, sumDec(c.sales.map((s) => s.dueAmount))),
      }))
      .sort((a, b) => b.billed - a.billed);
    return NextResponse.json({ generatedAt, type, currency: "BDT", rows });
  }

  if (type === "SUPPLIER_TOP") {
    const [suppliers, rmbRate] = await Promise.all([
      prisma.supplier.findMany({
        where: { organizationId: ctx.organizationId, isArchived: false },
        include: {
          purchaseOrders: {
            where: { status: { notIn: ["DRAFT", "CANCELLED"] }, ...(hasDate ? { orderDate: dateFilter } : {}) },
            select: { grandTotal: true, bdtGrandTotal: true, dueAmount: true, exchangeRate: true },
          },
          payments: {
            where: { status: "COMPLETED", type: "PURCHASE_PAYMENT", ...(hasDate ? { paymentDate: dateFilter } : {}) },
            select: { amount: true, bdtAmount: true, exchangeRate: true },
          },
        },
      }),
      getDefaultRmbToBdtRate(ctx.organizationId),
    ]);
    const rows = suppliers.map((s) => {
      const cur = (s.currency || "BDT").toUpperCase();
      const billed = sumDec(s.purchaseOrders.map((po) => po.grandTotal));
      const paid = sumDec(s.payments.map((p) => p.amount));
      const due = addDec(s.openingBalance, sumDec(s.purchaseOrders.map((po) => po.dueAmount)));
      return {
        id: s.id,
        name: s.name,
        country: s.country || "Bangladesh",
        currency: cur,
        billed,
        paid,
        due,
        indicativeBdtDue: cur === "RMB" ? mulDec(due, rmbRate) : due,
      };
    });
    return NextResponse.json({ generatedAt, type, currency: "MIXED (RMB/BDT)", rmbRate, rows });
  }

  if (type === "EMPLOYEE_TOP") {
    const employees = await prisma.employee.findMany({
      where: { organizationId: ctx.organizationId },
      include: {
        salaryRecords: { where: { status: "PAID" } },
        salaryAdvances: { where: { isSettled: false } },
      },
    });
    const rows = employees.map((e) => ({
      id: e.id,
      code: e.employeeCode,
      name: e.name,
      designation: e.designation || "—",
      baseSalary: toNumber(e.baseSalary),
      totalPaid: sumDec(e.salaryRecords.map((sr) => sr.netPayable)),
      pendingAdvances: sumDec(e.salaryAdvances.map((a) => a.amount)),
    }));
    return NextResponse.json({ generatedAt, type, currency: "BDT", rows });
  }

  if (type === "RECEIPTS_PAYMENTS") {
    const payments = await prisma.payment.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: "COMPLETED",
        ...(hasDate ? { paymentDate: dateFilter } : {}),
      },
      include: {
        customer: { select: { name: true } },
        supplier: { select: { name: true } },
        cashAccount: { select: { name: true } },
      },
      orderBy: { paymentDate: "desc" },
    });
    const receiptsTotal = sumDec(
      payments.filter((p) => p.type === "SALE_PAYMENT" || p.type === "LOAN_IN").map((p) => p.bdtAmount ?? p.amount)
    );
    const paymentsTotal = sumDec(
      payments.filter((p) => ["PURCHASE_PAYMENT", "EXPENSE_PAYMENT", "SALARY", "REFUND"].includes(p.type)).map((p) => p.bdtAmount ?? p.amount)
    );
    return NextResponse.json({
      generatedAt,
      type,
      currency: "BDT",
      receiptsTotal,
      paymentsTotal,
      netCashFlow: subDec(receiptsTotal, paymentsTotal),
      rows: payments,
    });
  }

  if (type === "REVENUE_BALANCE") {
    const [salesAgg, expAgg, batches, invBalances, accounts] = await Promise.all([
      prisma.sales.aggregate({
        where: {
          store: { organizationId: ctx.organizationId },
          status: { in: ["CONFIRMED", "PARTIALLY_PAID", "PAID", "COMPLETED"] },
          ...(hasDate ? { saleDate: dateFilter } : {}),
        },
        _sum: { grandTotal: true, cogsTotal: true, paidAmount: true, dueAmount: true },
      }),
      prisma.expense.aggregate({
        where: { organizationId: ctx.organizationId, status: { in: ["PAID", "APPROVED"] }, ...(hasDate ? { expenseDate: dateFilter } : {}) },
        _sum: { amount: true },
      }),
      prisma.inventoryBatch.findMany({
        where: { organizationId: ctx.organizationId, qtyRemaining: { gt: 0 } },
        select: { qtyRemaining: true, landedUnitCost: true },
      }),
      prisma.inventoryBalance.findMany({
        where: { store: { organizationId: ctx.organizationId }, quantity: { gt: 0 } },
        select: { quantity: true, averageCost: true },
      }),
      prisma.cashAccount.findMany({
        where: { store: { organizationId: ctx.organizationId }, isActive: true },
        select: { name: true, type: true, currency: true, currentBalance: true },
      }),
    ]);

    const stockValuation =
      batches.length > 0
        ? sumDec(batches.map((b) => mulDec(b.qtyRemaining, b.landedUnitCost)))
        : sumDec(invBalances.map((b) => mulDec(b.quantity, b.averageCost)));

    return NextResponse.json({
      generatedAt,
      type,
      currency: "BDT",
      statement: {
        recognizedRevenue: toNumber(salesAgg._sum.grandTotal),
        cogs: toNumber(salesAgg._sum.cogsTotal),
        expenses: toNumber(expAgg._sum.amount),
        receivables: toNumber(salesAgg._sum.dueAmount),
        stockValuation,
        accounts,
      },
    });
  }

  // STOCK_SHIPMENT summary
  const [batches, shipments] = await Promise.all([
    prisma.inventoryBatch.findMany({
      where: { organizationId: ctx.organizationId },
      include: { product: { select: { name: true, sku: true } }, shipment: { select: { shipmentNumber: true, freightMode: true } } },
    }),
    prisma.shipment.findMany({
      where: { organizationId: ctx.organizationId },
      include: { supplier: { select: { name: true } }, items: true },
    }),
  ]);
  return NextResponse.json({ generatedAt, type, currency: "BDT", batches, shipments });
}
