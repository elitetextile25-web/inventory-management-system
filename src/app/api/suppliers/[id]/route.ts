import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const UpdateSupplierSchema = z.object({
  name: z.string().min(1).trim().optional(),
  company: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  address: z.string().optional().nullable(),
  country: z.string().optional(),
  currency: z.enum(["BDT", "RMB"]).optional(),
  taxNumber: z.string().optional().nullable(),
  paymentTerms: z.coerce.number().int().min(0).optional(),
  creditLimit: z.coerce.number().min(0).optional(),
  notes: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("suppliers", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  const [supplier, currentRmbRate] = await Promise.all([
    prisma.supplier.findFirst({
      where: { id, organizationId: ctx.organizationId },
      include: {
        purchaseOrders: {
          where: { status: { notIn: ["CANCELLED"] } },
          orderBy: { orderDate: "desc" },
        },
        payments: {
          where: { status: "COMPLETED" },
          orderBy: { paymentDate: "desc" },
          include: { cashAccount: { select: { name: true, currency: true } } },
        },
        shipments: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    }),
    getDefaultRmbToBdtRate(ctx.organizationId),
  ]);

  if (!supplier) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }

  const cur = (supplier.currency || "BDT").toUpperCase();

  type LedgerRow = {
    id: string;
    date: string;
    type: string;
    reference: string;
    description: string;
    currency: string;
    exchangeRate: number;
    debit: number;
    credit: number;
    bdtSnapshot: number;
    balance: number;
    href?: string;
  };

  const events: Omit<LedgerRow, "balance">[] = [];

  if (toNumber(supplier.openingBalance) !== 0) {
    const ob = toNumber(supplier.openingBalance);
    const rate = cur === "RMB" ? currentRmbRate : 1;
    events.push({
      id: `ob-${supplier.id}`,
      date: supplier.createdAt.toISOString(),
      type: "OPENING_BALANCE",
      reference: "OPENING",
      description: `Opening Balance (${cur})`,
      currency: cur,
      exchangeRate: rate,
      debit: ob > 0 ? ob : 0,
      credit: ob < 0 ? Math.abs(ob) : 0,
      bdtSnapshot: mulDec(Math.abs(ob), rate),
    });
  }

  for (const po of supplier.purchaseOrders) {
    if (po.status === "DRAFT") continue;
    const poRate = toNumber(po.exchangeRate, 1);
    const bdtVal =
      po.bdtGrandTotal !== null && po.bdtGrandTotal !== undefined
        ? toNumber(po.bdtGrandTotal)
        : mulDec(po.grandTotal, poRate);
    events.push({
      id: `po-${po.id}`,
      date: po.orderDate.toISOString(),
      type: "PURCHASE_BILL",
      reference: po.orderNumber,
      description: `Purchase Order (${po.currency || cur})`,
      currency: po.currency || cur,
      exchangeRate: poRate,
      debit: toNumber(po.grandTotal),
      credit: 0,
      bdtSnapshot: bdtVal,
      href: `/purchases/${po.id}`,
    });
  }

  for (const p of supplier.payments) {
    const pRate = toNumber(p.exchangeRate, 1);
    const bdtVal =
      p.bdtAmount !== null && p.bdtAmount !== undefined
        ? toNumber(p.bdtAmount)
        : mulDec(p.amount, pRate);
    events.push({
      id: `pay-${p.id}`,
      date: p.paymentDate.toISOString(),
      type: p.type,
      reference: p.reference || p.id.slice(-8).toUpperCase(),
      description: `Supplier Payment via ${p.method}${p.cashAccount ? ` (${p.cashAccount.name})` : ""}`,
      currency: p.currency || cur,
      exchangeRate: pRate,
      debit: 0,
      credit: toNumber(p.amount),
      bdtSnapshot: bdtVal,
    });
  }

  events.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  const ledger: LedgerRow[] = events.map((ev) => {
    running = subDec(addDec(running, ev.debit), ev.credit);
    return { ...ev, balance: running };
  });

  const confirmedPOs = supplier.purchaseOrders.filter((po) => po.status !== "DRAFT");
  const totalPurchased = sumDec(confirmedPOs.map((po) => po.grandTotal));
  const totalPurchasedBdt = sumDec(
    confirmedPOs.map((po) =>
      po.bdtGrandTotal !== null && po.bdtGrandTotal !== undefined
        ? po.bdtGrandTotal
        : mulDec(po.grandTotal, po.exchangeRate || 1)
    )
  );
  const paidPayments = supplier.payments.filter((p) => p.type === "PURCHASE_PAYMENT");
  const totalPaid = sumDec(paidPayments.map((p) => p.amount));
  const totalPaidBdt = sumDec(
    paidPayments.map((p) =>
      p.bdtAmount !== null && p.bdtAmount !== undefined
        ? p.bdtAmount
        : mulDec(p.amount, p.exchangeRate || 1)
    )
  );

  const dueNative = Math.max(0, running);
  const indicativeDueBdt = cur === "RMB" ? mulDec(dueNative, currentRmbRate) : dueNative;

  const openPOs = confirmedPOs
    .filter((po) => toNumber(po.dueAmount) > 0)
    .map((po) => ({
      id: po.id,
      orderNumber: po.orderNumber,
      orderDate: po.orderDate,
      currency: po.currency || cur,
      exchangeRate: toNumber(po.exchangeRate, 1),
      grandTotal: toNumber(po.grandTotal),
      paidAmount: toNumber(po.paidAmount),
      dueAmount: toNumber(po.dueAmount),
    }));

  return NextResponse.json({
    supplier: {
      ...supplier,
      currency: cur,
      country: supplier.country || "Bangladesh",
      openingBalance: toNumber(supplier.openingBalance),
      creditLimit: toNumber(supplier.creditLimit),
    },
    summary: {
      currency: cur,
      currentRmbRate,
      openingBalance: toNumber(supplier.openingBalance),
      totalPurchased,
      totalPurchasedBdt,
      totalPaid,
      totalPaidBdt,
      outstandingDue: dueNative,
      indicativeDueBdt,
    },
    openPOs,
    shipments: supplier.shipments,
    ledger: ledger.reverse(),
  });
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("suppliers", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const existing = await prisma.supplier.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
    }

    const body = await req.json();
    const validated = UpdateSupplierSchema.parse(body);

    const updated = await prisma.supplier.update({
      where: { id },
      data: {
        ...(validated.name !== undefined ? { name: validated.name } : {}),
        ...(validated.company !== undefined ? { company: validated.company?.trim() || null } : {}),
        ...(validated.phone !== undefined ? { phone: validated.phone?.trim() || null } : {}),
        ...(validated.email !== undefined ? { email: validated.email?.trim() || null } : {}),
        ...(validated.address !== undefined ? { address: validated.address?.trim() || null } : {}),
        ...(validated.country !== undefined ? { country: validated.country } : {}),
        ...(validated.currency !== undefined ? { currency: validated.currency } : {}),
        ...(validated.taxNumber !== undefined ? { taxNumber: validated.taxNumber?.trim() || null } : {}),
        ...(validated.paymentTerms !== undefined ? { paymentTerms: validated.paymentTerms } : {}),
        ...(validated.creditLimit !== undefined ? { creditLimit: validated.creditLimit } : {}),
        ...(validated.notes !== undefined ? { notes: validated.notes?.trim() || null } : {}),
        ...(validated.isActive !== undefined ? { isActive: validated.isActive } : {}),
        ...(validated.isArchived !== undefined
          ? { isArchived: validated.isArchived, isActive: !validated.isArchived }
          : {}),
      },
    });

    await logAudit({
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorId: ctx.userId,
      action: validated.isArchived !== undefined
        ? validated.isArchived
          ? "SUPPLIER_ARCHIVED"
          : "SUPPLIER_RESTORED"
        : "SUPPLIER_UPDATED",
      entityType: "SUPPLIER",
      entityId: id,
      oldValues: { name: existing.name, currency: existing.currency, isArchived: existing.isArchived },
      newValues: { name: updated.name, currency: updated.currency, isArchived: updated.isArchived },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to update supplier" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("suppliers", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  const existing = await prisma.supplier.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      _count: {
        select: { purchaseOrders: true, shipments: true, payments: true, supplierTransactions: true },
      },
    },
  });

  if (!existing) {
    return NextResponse.json({ error: "Supplier not found" }, { status: 404 });
  }

  const linkedCount =
    existing._count.purchaseOrders +
    existing._count.shipments +
    existing._count.payments +
    existing._count.supplierTransactions;

  if (linkedCount > 0) {
    return NextResponse.json(
      {
        error: "Cannot delete supplier with linked purchase orders, shipments, or payments. Archive instead.",
        canArchive: true,
      },
      { status: 409 }
    );
  }

  await prisma.supplier.delete({ where: { id } });

  await logAudit({
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorId: ctx.userId,
    action: "SUPPLIER_DELETED",
    entityType: "SUPPLIER",
    entityId: id,
    oldValues: { name: existing.name },
  });

  return NextResponse.json({ success: true });
}
