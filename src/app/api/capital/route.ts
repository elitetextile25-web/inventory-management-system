import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, mulDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CapitalSchema = z.object({
  type: z.enum(["OPENING_CAPITAL", "CAPITAL_ADDITION", "OWNER_WITHDRAWAL"]),
  partnerName: z.string().min(1, "Owner / partner name is required").trim(),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  cashAccountId: z.string().optional().nullable(),
  txDate: z.string().optional(),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const authRes = await requirePermission("capital", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const [transactions, batches, invBalances, openSales, accounts, custOpening] = await Promise.all([
    prisma.capitalTransaction.findMany({
      where: { organizationId: ctx.organizationId },
      include: { cashAccount: { select: { id: true, name: true, type: true } } },
      orderBy: [{ txDate: "desc" }, { createdAt: "desc" }],
    }),
    prisma.inventoryBatch.findMany({
      where: { organizationId: ctx.organizationId, qtyRemaining: { gt: 0 } },
      select: { qtyRemaining: true, landedUnitCost: true },
    }),
    prisma.inventoryBalance.findMany({
      where: { store: { organizationId: ctx.organizationId }, quantity: { gt: 0 } },
      select: { quantity: true, averageCost: true },
    }),
    prisma.sales.findMany({
      where: { store: { organizationId: ctx.organizationId }, status: { notIn: ["DRAFT", "VOIDED"] }, dueAmount: { gt: 0 } },
      select: { dueAmount: true },
    }),
    prisma.cashAccount.findMany({
      where: { store: { organizationId: ctx.organizationId }, isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.customer.aggregate({
      where: { organizationId: ctx.organizationId, isArchived: false },
      _sum: { openingBalance: true },
    }),
  ]);

  const openingCapital = sumDec(
    transactions.filter((t) => t.type === "OPENING_CAPITAL").map((t) => t.amount)
  );
  const additionalCapital = sumDec(
    transactions.filter((t) => t.type === "CAPITAL_ADDITION").map((t) => t.amount)
  );
  const withdrawals = sumDec(
    transactions.filter((t) => t.type === "OWNER_WITHDRAWAL").map((t) => t.amount)
  );
  const netInvestedCapital = subDec(addDec(openingCapital, additionalCapital), withdrawals);

  // Use batch landed value if batches exist, otherwise store inventory balance valuation
  const batchStockValue = sumDec(batches.map((b) => mulDec(b.qtyRemaining, b.landedUnitCost, 2)));
  const storeStockValue = sumDec(invBalances.map((b) => mulDec(b.quantity, b.averageCost, 2)));
  const stockValue = batches.length > 0 ? batchStockValue : storeStockValue;

  const marketReceivables = addDec(
    sumDec(openSales.map((s) => s.dueAmount)),
    toNumber(custOpening._sum.openingBalance)
  );

  const cashBalance = sumDec(
    accounts.filter((a) => a.type === "CASH" && a.currency !== "RMB").map((a) => a.currentBalance)
  );
  const bankBalance = sumDec(
    accounts.filter((a) => a.type !== "CASH" && a.currency !== "RMB").map((a) => a.currentBalance)
  );

  return NextResponse.json({
    transactions,
    accounts,
    summary: {
      openingCapital,
      additionalCapital,
      withdrawals,
      netInvestedCapital,
      stockValue,
      marketReceivables,
      cashBalance,
      bankBalance,
      totalBusinessAssets: sumDec([stockValue, marketReceivables, cashBalance, bankBalance]),
    },
  });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("capital", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CapitalSchema.parse(body);

    const record = await prisma.$transaction(async (tx) => {
      const count = await tx.capitalTransaction.count({ where: { organizationId: ctx.organizationId } });
      const reference = `CAP-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      const created = await tx.capitalTransaction.create({
        data: {
          organizationId: ctx.organizationId,
          reference,
          type: validated.type,
          partnerName: validated.partnerName,
          amount: validated.amount,
          cashAccountId: validated.cashAccountId || null,
          txDate: validated.txDate ? new Date(validated.txDate) : new Date(),
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
        },
        include: { cashAccount: { select: { id: true, name: true, type: true } } },
      });

      const isInflow = validated.type !== "OWNER_WITHDRAWAL";
      if (validated.cashAccountId) {
        const acct = await tx.cashAccount.findUnique({ where: { id: validated.cashAccountId } });
        if (acct) {
          const nextBal = isInflow
            ? addDec(acct.currentBalance, validated.amount, 2)
            : subDec(acct.currentBalance, validated.amount, 2);
          await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: nextBal } });
          await tx.cashTransaction.create({
            data: {
              cashAccountId: acct.id,
              type: isInflow ? "IN" : "OUT",
              amount: validated.amount,
              balance: nextBal,
              referenceType: validated.type,
              referenceId: created.id,
              notes: `${validated.type.replace(/_/g, " ")} (${validated.partnerName})`,
              createdBy: ctx.userId,
            },
          });
        }
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "CAPITAL_TRANSACTION",
          entityType: "CAPITAL",
          entityId: created.id,
          newValues: { reference, type: validated.type, partnerName: validated.partnerName, amount: validated.amount },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: record }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to record capital transaction" }, { status: 400 });
  }
}
