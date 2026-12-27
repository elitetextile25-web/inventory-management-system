import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CreateExpenseSchema = z.object({
  categoryId: z.string().min(1, "Expense category is required"),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  expenseDate: z.string().min(1),
  paymentMethod: z
    .enum(["CASH", "BANK", "CARD", "MOBILE_BANKING", "CHEQUE", "OTHER"])
    .default("CASH"),
  cashAccountId: z.string().optional().nullable(),
  reference: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  attachmentUrl: z.string().optional().nullable(),
  status: z.enum(["DRAFT", "PAID"]).default("PAID"),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("expenses", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const categoryId = searchParams.get("categoryId");

  const where: any = { organizationId: ctx.organizationId };
  if (categoryId && categoryId !== "ALL") where.categoryId = categoryId;
  if (from || to) {
    where.expenseDate = {};
    if (from) where.expenseDate.gte = new Date(`${from}T00:00:00.000Z`);
    if (to) where.expenseDate.lte = new Date(`${to}T23:59:59.999Z`);
  }

  const now = new Date();
  const startToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const startYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));

  const [expenses, categories, accounts, todayAgg, monthAgg, yearAgg] = await Promise.all([
    prisma.expense.findMany({
      where,
      include: {
        category: { select: { id: true, name: true } },
        cashAccount: { select: { id: true, name: true } },
      },
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.expenseCategory.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.cashAccount.findMany({
      where: { store: { organizationId: ctx.organizationId }, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.expense.aggregate({
      where: { organizationId: ctx.organizationId, status: "PAID", expenseDate: { gte: startToday } },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { organizationId: ctx.organizationId, status: "PAID", expenseDate: { gte: startMonth } },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { organizationId: ctx.organizationId, status: "PAID", expenseDate: { gte: startYear } },
      _sum: { amount: true },
    }),
  ]);

  return NextResponse.json({
    data: expenses,
    categories,
    accounts,
    summary: {
      today: toNumber(todayAgg._sum.amount),
      thisMonth: toNumber(monthAgg._sum.amount),
      thisYear: toNumber(yearAgg._sum.amount),
      filteredTotal: sumDec(expenses.filter((e) => e.status === "PAID").map((e) => e.amount)),
    },
  });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("expenses", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CreateExpenseSchema.parse(body);

    const expense = await prisma.$transaction(async (tx) => {
      const ref =
        validated.reference?.trim() ||
        `EXP-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

      const created = await tx.expense.create({
        data: {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          categoryId: validated.categoryId,
          amount: validated.amount,
          expenseDate: new Date(validated.expenseDate),
          paymentMethod: validated.paymentMethod,
          cashAccountId: validated.cashAccountId || null,
          reference: ref,
          notes: validated.notes?.trim() || null,
          attachmentUrl: validated.attachmentUrl?.trim() || null,
          status: validated.status,
          approvedBy: validated.status === "PAID" ? ctx.userId : null,
          createdBy: ctx.userId,
        },
        include: { category: true, cashAccount: true },
      });

      if (validated.status === "PAID") {
        await tx.payment.create({
          data: {
            organizationId: ctx.organizationId,
            storeId: ctx.storeId,
            cashAccountId: validated.cashAccountId || null,
            type: "EXPENSE_PAYMENT",
            method: validated.paymentMethod,
            currency: "BDT",
            exchangeRate: 1,
            amount: validated.amount,
            bdtAmount: validated.amount,
            reference: ref,
            paymentDate: new Date(validated.expenseDate),
            status: "COMPLETED",
            notes: `Office Expense (${created.category?.name || "Expense"}): ${validated.notes || ""}`,
            createdBy: ctx.userId,
          },
        });

        if (validated.cashAccountId) {
          const acct = await tx.cashAccount.findUnique({ where: { id: validated.cashAccountId } });
          if (acct) {
            const nextBal = subDec(acct.currentBalance, validated.amount, 2);
            await tx.cashAccount.update({
              where: { id: acct.id },
              data: { currentBalance: nextBal },
            });
            await tx.cashTransaction.create({
              data: {
                cashAccountId: acct.id,
                type: "OUT",
                amount: validated.amount,
                balance: nextBal,
                referenceType: "EXPENSE",
                referenceId: created.id,
                notes: `${created.category?.name || "Expense"} Ref ${ref}`,
                createdBy: ctx.userId,
              },
            });
          }
        }
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "EXPENSE_CREATED",
          entityType: "EXPENSE",
          entityId: created.id,
          newValues: { category: created.category?.name, amount: validated.amount, reference: ref },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: expense }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to record expense" }, { status: 400 });
  }
}
