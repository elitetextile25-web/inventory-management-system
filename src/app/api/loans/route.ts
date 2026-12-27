import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CreateLoanSchema = z.object({
  partyName: z.string().min(1).trim(),
  partyPhone: z.string().optional().nullable(),
  direction: z.enum(["TAKEN", "GIVEN"]).default("TAKEN"),
  principal: z.coerce.number().positive(),
  cashAccountId: z.string().optional().nullable(),
  loanDate: z.string().optional(),
  dueDate: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const authRes = await requirePermission("capital", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const loans = await prisma.loan.findMany({
    where: { organizationId: ctx.organizationId },
    include: { transactions: { orderBy: { txDate: "desc" } } },
    orderBy: [{ loanDate: "desc" }, { createdAt: "desc" }],
  });

  const totalTakenBalance = sumDec(
    loans.filter((l) => l.direction === "TAKEN").map((l) => l.balance)
  );
  const totalGivenBalance = sumDec(
    loans.filter((l) => l.direction === "GIVEN").map((l) => l.balance)
  );

  return NextResponse.json({ data: loans, summary: { totalTakenBalance, totalGivenBalance } });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("capital", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();

    if (body.action === "REPAY") {
      const loan = await prisma.loan.findFirst({
        where: { id: body.loanId, organizationId: ctx.organizationId },
      });
      if (!loan) return NextResponse.json({ error: "Loan not found" }, { status: 404 });
      const amt = toNumber(body.amount);
      if (amt <= 0) return NextResponse.json({ error: "Repayment amount must be positive" }, { status: 400 });

      const updated = await prisma.$transaction(async (tx) => {
        const nextPaid = addDec(loan.paidAmount, amt, 2);
        const nextBal = Math.max(0, subDec(loan.principal, nextPaid, 2));
        const res = await tx.loan.update({
          where: { id: loan.id },
          data: {
            paidAmount: nextPaid,
            balance: nextBal,
            status: nextBal <= 0 ? "SETTLED" : "ACTIVE",
          },
        });
        await tx.loanTransaction.create({
          data: {
            loanId: loan.id,
            type: "REPAYMENT",
            amount: amt,
            cashAccountId: body.cashAccountId || null,
            notes: body.notes || "Loan repayment",
            createdBy: ctx.userId,
          },
        });

        if (body.cashAccountId) {
          const acct = await tx.cashAccount.findUnique({ where: { id: body.cashAccountId } });
          if (acct) {
            // If loan was TAKEN, repaying is OUT; if GIVEN, receiving repayment is IN
            const isOut = loan.direction === "TAKEN";
            const nextAcctBal = isOut ? subDec(acct.currentBalance, amt, 2) : addDec(acct.currentBalance, amt, 2);
            await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: nextAcctBal } });
            await tx.cashTransaction.create({
              data: {
                cashAccountId: acct.id,
                type: isOut ? "OUT" : "IN",
                amount: amt,
                balance: nextAcctBal,
                referenceType: "LOAN_REPAYMENT",
                referenceId: loan.id,
                notes: `Loan ${loan.reference} repayment (${loan.partyName})`,
                createdBy: ctx.userId,
              },
            });
          }
        }
        return res;
      });

      return NextResponse.json({ success: true, data: updated });
    }

    const validated = CreateLoanSchema.parse(body);
    const loan = await prisma.$transaction(async (tx) => {
      const count = await tx.loan.count({ where: { organizationId: ctx.organizationId } });
      const reference = `LON-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      const created = await tx.loan.create({
        data: {
          organizationId: ctx.organizationId,
          reference,
          partyName: validated.partyName,
          partyPhone: validated.partyPhone?.trim() || null,
          direction: validated.direction,
          principal: validated.principal,
          paidAmount: 0,
          balance: validated.principal,
          loanDate: validated.loanDate ? new Date(validated.loanDate) : new Date(),
          dueDate: validated.dueDate ? new Date(validated.dueDate) : null,
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
          transactions: {
            create: {
              type: "DISBURSEMENT",
              amount: validated.principal,
              cashAccountId: validated.cashAccountId || null,
              notes: "Initial loan principal",
              createdBy: ctx.userId,
            },
          },
        },
      });

      if (validated.cashAccountId) {
        const acct = await tx.cashAccount.findUnique({ where: { id: validated.cashAccountId } });
        if (acct) {
          const isIn = validated.direction === "TAKEN";
          const nextBal = isIn
            ? addDec(acct.currentBalance, validated.principal, 2)
            : subDec(acct.currentBalance, validated.principal, 2);
          await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: nextBal } });
          await tx.cashTransaction.create({
            data: {
              cashAccountId: acct.id,
              type: isIn ? "IN" : "OUT",
              amount: validated.principal,
              balance: nextBal,
              referenceType: "LOAN",
              referenceId: created.id,
              notes: `Loan ${reference} (${validated.direction}) - ${validated.partyName}`,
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
          action: "LOAN_CREATED",
          entityType: "LOAN",
          entityId: created.id,
          newValues: { reference, partyName: validated.partyName, direction: validated.direction, principal: validated.principal },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: loan }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to record loan" }, { status: 400 });
  }
}
