import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const SupplierSchema = z.object({
  name: z.string().min(1, "Supplier name is required").trim(),
  company: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().email("Invalid email").optional().nullable().or(z.literal("")),
  address: z.string().optional().nullable(),
  country: z.string().default("Bangladesh"),
  currency: z.enum(["BDT", "RMB"]).default("BDT"),
  taxNumber: z.string().optional().nullable(),
  paymentTerms: z.coerce.number().int().min(0).default(0),
  creditLimit: z.coerce.number().min(0).default(0),
  openingBalance: z.coerce.number().default(0),
  notes: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("suppliers", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search")?.trim() || "";
  const currencyFilter = searchParams.get("currency") || "ALL"; // ALL | RMB | BDT
  const status = searchParams.get("status") || "ACTIVE";

  const where: any = { organizationId: ctx.organizationId };
  if (status === "ACTIVE") where.isArchived = false;
  else if (status === "ARCHIVED") where.isArchived = true;
  if (currencyFilter !== "ALL") where.currency = currencyFilter;

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { company: { contains: search, mode: "insensitive" } },
      { phone: { contains: search, mode: "insensitive" } },
      { country: { contains: search, mode: "insensitive" } },
    ];
  }

  const [suppliers, currentRmbRate] = await Promise.all([
    prisma.supplier.findMany({
      where,
      include: {
        purchaseOrders: {
          where: { status: { notIn: ["DRAFT", "CANCELLED"] } },
          select: {
            id: true,
            currency: true,
            exchangeRate: true,
            grandTotal: true,
            bdtGrandTotal: true,
            paidAmount: true,
            dueAmount: true,
          },
        },
        payments: {
          where: { status: "COMPLETED", type: "PURCHASE_PAYMENT" },
          select: { id: true, currency: true, exchangeRate: true, amount: true, bdtAmount: true, purchaseOrderId: true },
        },
        _count: { select: { purchaseOrders: true, shipments: true } },
      },
      orderBy: { name: "asc" },
    }),
    getDefaultRmbToBdtRate(ctx.organizationId),
  ]);

  const enriched = suppliers.map((s) => {
    const cur = (s.currency || "BDT").toUpperCase();
    const totalBilled = sumDec(s.purchaseOrders.map((po) => po.grandTotal));
    const poDueSum = sumDec(s.purchaseOrders.map((po) => po.dueAmount));
    const unlinkedPaid = sumDec(
      s.payments.filter((p) => !p.purchaseOrderId).map((p) => p.amount)
    );
    const totalPaid = sumDec(s.payments.map((p) => p.amount));
    const totalPaidBdtSnapshot = sumDec(
      s.payments.map((p) =>
        p.bdtAmount !== null && p.bdtAmount !== undefined
          ? p.bdtAmount
          : mulDec(p.amount, p.exchangeRate || 1)
      )
    );
    const dueBalance = Math.max(0, subDec(addDec(s.openingBalance, poDueSum), unlinkedPaid));
    const indicativeBdtDue = cur === "RMB" ? mulDec(dueBalance, currentRmbRate) : dueBalance;

    return {
      id: s.id,
      name: s.name,
      company: s.company,
      phone: s.phone,
      email: s.email,
      address: s.address,
      country: s.country || "Bangladesh",
      currency: cur,
      openingBalance: toNumber(s.openingBalance),
      isActive: s.isActive,
      isArchived: s.isArchived,
      ordersCount: s._count.purchaseOrders,
      shipmentsCount: s._count.shipments,
      totalBilled,
      totalPaid,
      totalPaidBdtSnapshot,
      dueBalance,
      indicativeBdtDue,
      createdAt: s.createdAt,
    };
  });

  const totalDueRmb = sumDec(enriched.filter((s) => s.currency === "RMB").map((s) => s.dueBalance));
  const totalDueBdt = sumDec(enriched.filter((s) => s.currency === "BDT").map((s) => s.dueBalance));

  return NextResponse.json({
    data: enriched,
    summary: {
      totalSuppliers: enriched.length,
      chinaSuppliers: enriched.filter((s) => s.currency === "RMB").length,
      totalDueRmb,
      totalDueBdt,
      indicativeTotalDueBdt: addDec(totalDueBdt, mulDec(totalDueRmb, currentRmbRate)),
      currentRmbRate,
    },
  });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("suppliers", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = SupplierSchema.parse(body);

    const supplier = await prisma.$transaction(async (tx) => {
      const created = await tx.supplier.create({
        data: {
          organizationId: ctx.organizationId,
          name: validated.name,
          company: validated.company?.trim() || null,
          phone: validated.phone?.trim() || null,
          email: validated.email?.trim() || null,
          address: validated.address?.trim() || null,
          country: validated.country || (validated.currency === "RMB" ? "China" : "Bangladesh"),
          currency: validated.currency,
          taxNumber: validated.taxNumber?.trim() || null,
          paymentTerms: validated.paymentTerms,
          creditLimit: validated.creditLimit,
          openingBalance: validated.openingBalance,
          notes: validated.notes?.trim() || null,
        },
      });

      if (validated.openingBalance !== 0) {
        const rate = validated.currency === "RMB" ? await getDefaultRmbToBdtRate(ctx.organizationId) : 1;
        await tx.supplierTransaction.create({
          data: {
            supplierId: created.id,
            type: "OPENING_BALANCE",
            amount: validated.openingBalance,
            currency: validated.currency,
            exchangeRate: rate,
            bdtAmount: mulDec(validated.openingBalance, rate),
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
          action: "SUPPLIER_CREATED",
          entityType: "SUPPLIER",
          entityId: created.id,
          newValues: { name: created.name, currency: created.currency, country: created.country },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: supplier }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to create supplier" }, { status: 500 });
  }
}
