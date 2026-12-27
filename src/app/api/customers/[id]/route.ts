import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const UpdateCustomerSchema = z.object({
  name: z.string().min(1).trim().optional(),
  company: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  address: z.string().optional().nullable(),
  creditLimit: z.coerce.number().min(0).optional(),
  paymentTerms: z.coerce.number().int().min(0).optional(),
  notes: z.string().optional().nullable(),
  isActive: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("customers", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  const customer = await prisma.customer.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      sales: {
        where: { status: { notIn: ["VOIDED"] } },
        orderBy: { saleDate: "desc" },
        include: {
          returns: {
            where: { status: { in: ["CONFIRMED", "REFUNDED", "PARTIALLY_REFUNDED"] } },
            select: { id: true, returnNumber: true, totalAmount: true, returnDate: true },
          },
        },
      },
      payments: {
        where: { status: "COMPLETED" },
        orderBy: { paymentDate: "desc" },
        include: {
          cashAccount: { select: { name: true } },
          allocations: { include: { sale: { select: { invoiceNumber: true } } } },
        },
      },
      memos: {
        orderBy: { memoDate: "desc" },
        take: 25,
      },
    },
  });

  if (!customer) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  // Build chronological ledger from authoritative posted records
  type LedgerRow = {
    id: string;
    date: string;
    type: string;
    reference: string;
    description: string;
    debit: number;
    credit: number;
    balance: number;
    href?: string;
  };

  const events: Omit<LedgerRow, "balance">[] = [];

  if (toNumber(customer.openingBalance) !== 0) {
    const ob = toNumber(customer.openingBalance);
    events.push({
      id: `ob-${customer.id}`,
      date: customer.createdAt.toISOString(),
      type: "OPENING_BALANCE",
      reference: "OPENING",
      description: "Opening Customer Balance",
      debit: ob > 0 ? ob : 0,
      credit: ob < 0 ? Math.abs(ob) : 0,
    });
  }

  for (const s of customer.sales) {
    if (s.status === "DRAFT") continue;
    events.push({
      id: `sale-${s.id}`,
      date: s.saleDate.toISOString(),
      type: "INVOICE",
      reference: s.invoiceNumber,
      description: `Sales Invoice (${s.channel})`,
      debit: toNumber(s.grandTotal),
      credit: 0,
      href: `/sales/${s.id}`,
    });
    for (const r of s.returns) {
      events.push({
        id: `ret-${r.id}`,
        date: r.returnDate.toISOString(),
        type: "SALE_RETURN",
        reference: r.returnNumber,
        description: `Sales Return against ${s.invoiceNumber}`,
        debit: 0,
        credit: toNumber(r.totalAmount),
      });
    }
  }

  for (const p of customer.payments) {
    const isReceipt = p.type === "SALE_PAYMENT";
    const isRefund = p.type === "REFUND";
    events.push({
      id: `pay-${p.id}`,
      date: p.paymentDate.toISOString(),
      type: p.type,
      reference: p.reference || p.id.slice(-8).toUpperCase(),
      description: `${isReceipt ? "Payment Received" : isRefund ? "Refund Paid" : p.type} via ${p.method}${p.cashAccount ? ` (${p.cashAccount.name})` : ""}`,
      debit: isRefund ? toNumber(p.amount) : 0,
      credit: isReceipt ? toNumber(p.amount) : 0,
    });
  }

  events.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  let running = 0;
  const ledger: LedgerRow[] = events.map((ev) => {
    running = subDec(addDec(running, ev.debit), ev.credit);
    return { ...ev, balance: running };
  });

  const confirmedSales = customer.sales.filter((s) => s.status !== "DRAFT");
  const totalInvoiced = sumDec(confirmedSales.map((s) => s.grandTotal));
  const totalCollected = sumDec(
    customer.payments.filter((p) => p.type === "SALE_PAYMENT").map((p) => p.amount)
  );
  const openInvoices = confirmedSales
    .filter((s) => toNumber(s.dueAmount) > 0)
    .map((s) => ({
      id: s.id,
      invoiceNumber: s.invoiceNumber,
      saleDate: s.saleDate,
      grandTotal: toNumber(s.grandTotal),
      paidAmount: toNumber(s.paidAmount),
      dueAmount: toNumber(s.dueAmount),
    }));

  return NextResponse.json({
    customer: {
      id: customer.id,
      name: customer.name,
      company: customer.company,
      phone: customer.phone,
      email: customer.email,
      address: customer.address,
      creditLimit: toNumber(customer.creditLimit),
      paymentTerms: customer.paymentTerms,
      openingBalance: toNumber(customer.openingBalance),
      notes: customer.notes,
      isActive: customer.isActive,
      isArchived: customer.isArchived,
      createdAt: customer.createdAt,
    },
    summary: {
      openingBalance: toNumber(customer.openingBalance),
      totalInvoiced,
      totalCollected,
      outstandingBalance: Math.max(0, running),
      openInvoicesCount: openInvoices.length,
    },
    openInvoices,
    ledger: ledger.reverse(),
    memos: customer.memos,
  });
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("customers", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  try {
    const existing = await prisma.customer.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }

    const body = await req.json();
    const validated = UpdateCustomerSchema.parse(body);

    const updated = await prisma.customer.update({
      where: { id },
      data: {
        ...(validated.name !== undefined ? { name: validated.name } : {}),
        ...(validated.company !== undefined ? { company: validated.company?.trim() || null } : {}),
        ...(validated.phone !== undefined ? { phone: validated.phone?.trim() || null } : {}),
        ...(validated.email !== undefined ? { email: validated.email?.trim() || null } : {}),
        ...(validated.address !== undefined ? { address: validated.address?.trim() || null } : {}),
        ...(validated.creditLimit !== undefined ? { creditLimit: validated.creditLimit } : {}),
        ...(validated.paymentTerms !== undefined ? { paymentTerms: validated.paymentTerms } : {}),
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
          ? "CUSTOMER_ARCHIVED"
          : "CUSTOMER_RESTORED"
        : "CUSTOMER_UPDATED",
      entityType: "CUSTOMER",
      entityId: id,
      oldValues: { name: existing.name, isArchived: existing.isArchived },
      newValues: { name: updated.name, isArchived: updated.isArchived },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to update customer" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const authRes = await requirePermission("customers", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;
  const { id } = await params;

  const existing = await prisma.customer.findFirst({
    where: { id, organizationId: ctx.organizationId },
    include: {
      _count: {
        select: { sales: true, payments: true, memos: true, customerTransactions: true },
      },
    },
  });

  if (!existing) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  const linkedCount =
    existing._count.sales +
    existing._count.payments +
    existing._count.memos +
    existing._count.customerTransactions;

  if (linkedCount > 0) {
    return NextResponse.json(
      {
        error:
          "Cannot delete a customer with linked financial transactions, invoices, or memos. Archive the customer instead.",
        canArchive: true,
      },
      { status: 409 }
    );
  }

  await prisma.customer.delete({ where: { id } });

  await logAudit({
    organizationId: ctx.organizationId,
    storeId: ctx.storeId,
    actorId: ctx.userId,
    action: "CUSTOMER_DELETED",
    entityType: "CUSTOMER",
    entityId: id,
    oldValues: { name: existing.name },
  });

  return NextResponse.json({ success: true });
}
