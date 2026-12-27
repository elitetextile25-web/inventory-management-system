import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CustomerSchema = z.object({
  name: z.string().min(1, "Customer name is required").trim(),
  company: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email("Invalid email").optional().nullable().or(z.literal("")),
  address: z.string().optional().nullable(),
  creditLimit: z.coerce.number().min(0).default(0),
  paymentTerms: z.coerce.number().int().min(0).default(0),
  openingBalance: z.coerce.number().default(0),
  notes: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("customers", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search")?.trim() || "";
  const status = searchParams.get("status") || "ACTIVE"; // ACTIVE | ARCHIVED | ALL
  const dueOnly = searchParams.get("dueOnly") === "true";

  const where: any = { organizationId: ctx.organizationId };
  if (status === "ACTIVE") where.isArchived = false;
  else if (status === "ARCHIVED") where.isArchived = true;

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { company: { contains: search, mode: "insensitive" } },
      { phone: { contains: search, mode: "insensitive" } },
      { email: { contains: search, mode: "insensitive" } },
    ];
  }

  const customers = await prisma.customer.findMany({
    where,
    include: {
      sales: {
        where: { status: { notIn: ["DRAFT", "VOIDED"] } },
        select: { id: true, grandTotal: true, paidAmount: true, dueAmount: true, saleDate: true },
      },
      payments: {
        where: { status: "COMPLETED", type: "SALE_PAYMENT" },
        select: { id: true, amount: true, saleId: true },
      },
      _count: { select: { sales: true, memos: true } },
    },
    orderBy: { name: "asc" },
  });

  const enriched = customers.map((c) => {
    const totalSales = sumDec(c.sales.map((s) => s.grandTotal));
    // Sum invoice-level payments or direct payments not yet reflected, ensuring ledger matches Sales + Opening - Receipts
    const totalInvoiceDue = sumDec(c.sales.map((s) => s.dueAmount));
    const unlinkedPayments = sumDec(
      c.payments.filter((p) => !p.saleId).map((p) => p.amount)
    );
    const totalCollected = sumDec(c.payments.map((p) => p.amount));
    const outstandingDue = Math.max(
      0,
      subDec(addDec(c.openingBalance, totalInvoiceDue), unlinkedPayments)
    );

    return {
      id: c.id,
      name: c.name,
      company: c.company,
      phone: c.phone,
      email: c.email,
      address: c.address,
      creditLimit: toNumber(c.creditLimit),
      paymentTerms: c.paymentTerms,
      openingBalance: toNumber(c.openingBalance),
      notes: c.notes,
      isActive: c.isActive,
      isArchived: c.isArchived,
      salesCount: c._count.sales,
      memosCount: c._count.memos,
      totalSales,
      totalCollected,
      outstandingDue,
      createdAt: c.createdAt,
    };
  });

  const filtered = dueOnly ? enriched.filter((c) => c.outstandingDue > 0) : enriched;
  const totalMarketDue = sumDec(enriched.map((c) => c.outstandingDue));
  const customersWithDue = enriched.filter((c) => c.outstandingDue > 0).length;

  return NextResponse.json({
    data: filtered,
    summary: {
      totalCustomers: enriched.length,
      customersWithDue,
      totalMarketDue,
    },
  });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("customers", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CustomerSchema.parse(body);

    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          organizationId: ctx.organizationId,
          name: validated.name,
          company: validated.company?.trim() || null,
          phone: validated.phone?.trim() || null,
          email: validated.email?.trim() || null,
          address: validated.address?.trim() || null,
          creditLimit: validated.creditLimit,
          paymentTerms: validated.paymentTerms,
          openingBalance: validated.openingBalance,
          notes: validated.notes?.trim() || null,
        },
      });

      if (validated.openingBalance !== 0) {
        await tx.customerTransaction.create({
          data: {
            customerId: created.id,
            type: "OPENING_BALANCE",
            amount: validated.openingBalance,
            notes: "Initial opening balance",
            createdBy: ctx.userId,
          },
        });
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "CUSTOMER_CREATED",
          entityType: "CUSTOMER",
          entityId: created.id,
          newValues: { name: created.name, openingBalance: validated.openingBalance },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: customer }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to create customer" }, { status: 500 });
  }
}
