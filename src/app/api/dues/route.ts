import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";

export async function GET(req: Request) {
  const authRes = await requirePermission("dues", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const asOfStr = searchParams.get("asOf") || new Date().toISOString().slice(0, 10);
  const asOfDate = new Date(`${asOfStr}T23:59:59.999Z`);

  const [customers, suppliers, currentRmbRate] = await Promise.all([
    prisma.customer.findMany({
      where: { organizationId: ctx.organizationId, isArchived: false },
      include: {
        sales: {
          where: { status: { notIn: ["DRAFT", "VOIDED"] }, saleDate: { lte: asOfDate } },
          select: { id: true, invoiceNumber: true, saleDate: true, grandTotal: true, paidAmount: true, dueAmount: true },
        },
        payments: {
          where: { status: "COMPLETED", type: "SALE_PAYMENT", paymentDate: { lte: asOfDate } },
          select: { amount: true, saleId: true },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.supplier.findMany({
      where: { organizationId: ctx.organizationId, isArchived: false },
      include: {
        purchaseOrders: {
          where: { status: { notIn: ["DRAFT", "CANCELLED"] }, orderDate: { lte: asOfDate } },
          select: { id: true, orderNumber: true, orderDate: true, currency: true, exchangeRate: true, grandTotal: true, bdtGrandTotal: true, dueAmount: true },
        },
        payments: {
          where: { status: "COMPLETED", type: "PURCHASE_PAYMENT", paymentDate: { lte: asOfDate } },
          select: { amount: true, bdtAmount: true, exchangeRate: true, purchaseOrderId: true },
        },
      },
      orderBy: { name: "asc" },
    }),
    getDefaultRmbToBdtRate(ctx.organizationId),
  ]);

  const msPerDay = 1000 * 60 * 60 * 24;

  const customerDues = customers
    .map((c) => {
      const openInvoices = c.sales.filter((s) => toNumber(s.dueAmount) > 0);
      const unlinkedReceipts = sumDec(c.payments.filter((p) => !p.saleId).map((p) => p.amount));
      const invDueSum = sumDec(openInvoices.map((s) => s.dueAmount));
      const due = Math.max(0, subDec(addDec(c.openingBalance, invDueSum), unlinkedReceipts));

      const buckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
      for (const inv of openInvoices) {
        const ageDays = Math.floor((asOfDate.getTime() - inv.saleDate.getTime()) / msPerDay);
        const amt = toNumber(inv.dueAmount);
        if (ageDays <= 30) buckets.d0_30 = addDec(buckets.d0_30, amt);
        else if (ageDays <= 60) buckets.d31_60 = addDec(buckets.d31_60, amt);
        else if (ageDays <= 90) buckets.d61_90 = addDec(buckets.d61_90, amt);
        else buckets.d90_plus = addDec(buckets.d90_plus, amt);
      }

      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        due,
        openInvoicesCount: openInvoices.length,
        buckets,
      };
    })
    .filter((c) => c.due > 0)
    .sort((a, b) => b.due - a.due);

  const supplierDues = suppliers
    .map((s) => {
      const cur = (s.currency || "BDT").toUpperCase();
      const openPOs = s.purchaseOrders.filter((po) => toNumber(po.dueAmount) > 0);
      const unlinkedPaid = sumDec(s.payments.filter((p) => !p.purchaseOrderId).map((p) => p.amount));
      const poDueSum = sumDec(openPOs.map((po) => po.dueAmount));
      const due = Math.max(0, subDec(addDec(s.openingBalance, poDueSum), unlinkedPaid));
      const totalPaidNative = sumDec(s.payments.map((p) => p.amount));
      const totalPaidBdtSnapshot = sumDec(
        s.payments.map((p) =>
          p.bdtAmount !== null && p.bdtAmount !== undefined
            ? p.bdtAmount
            : mulDec(p.amount, p.exchangeRate || 1)
        )
      );

      const buckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
      for (const po of openPOs) {
        const ageDays = Math.floor((asOfDate.getTime() - po.orderDate.getTime()) / msPerDay);
        const amt = toNumber(po.dueAmount);
        if (ageDays <= 30) buckets.d0_30 = addDec(buckets.d0_30, amt);
        else if (ageDays <= 60) buckets.d31_60 = addDec(buckets.d31_60, amt);
        else if (ageDays <= 90) buckets.d61_90 = addDec(buckets.d61_90, amt);
        else buckets.d90_plus = addDec(buckets.d90_plus, amt);
      }

      return {
        id: s.id,
        name: s.name,
        country: s.country || "Bangladesh",
        currency: cur,
        due,
        indicativeBdtDue: cur === "RMB" ? mulDec(due, currentRmbRate) : due,
        totalPaidNative,
        totalPaidBdtSnapshot,
        openPOsCount: openPOs.length,
        buckets,
      };
    })
    .filter((s) => s.due > 0 || s.totalPaidNative > 0)
    .sort((a, b) => b.indicativeBdtDue - a.indicativeBdtDue);

  return NextResponse.json({
    asOfDate: asOfStr,
    currentRmbRate,
    customerDues,
    supplierDues,
    totals: {
      totalCustomerMarketDue: sumDec(customerDues.map((c) => c.due)),
      totalSupplierDueRmb: sumDec(supplierDues.filter((s) => s.currency === "RMB").map((s) => s.due)),
      totalSupplierDueBdt: sumDec(supplierDues.filter((s) => s.currency === "BDT").map((s) => s.due)),
    },
  });
}
