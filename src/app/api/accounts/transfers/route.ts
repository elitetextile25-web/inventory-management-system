import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, mulDec, subDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const TransferSchema = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  amount: z.coerce.number().positive("Transfer amount must be positive"),
  exchangeRate: z.coerce.number().positive().default(1),
  transferDate: z.string().optional(),
  notes: z.string().optional().nullable(),
  idempotencyKey: z.string().optional().nullable(),
});

export async function POST(req: Request) {
  const authRes = await requirePermission("accounts", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = TransferSchema.parse(body);

    if (validated.fromAccountId === validated.toAccountId) {
      return NextResponse.json({ error: "Source and destination accounts must differ" }, { status: 400 });
    }

    if (validated.idempotencyKey) {
      const dup = await prisma.fundTransfer.findUnique({ where: { idempotencyKey: validated.idempotencyKey } });
      if (dup) return NextResponse.json({ success: true, data: dup, duplicatePrevented: true });
    }

    const [fromAcct, toAcct] = await Promise.all([
      prisma.cashAccount.findFirst({ where: { id: validated.fromAccountId, store: { organizationId: ctx.organizationId } } }),
      prisma.cashAccount.findFirst({ where: { id: validated.toAccountId, store: { organizationId: ctx.organizationId } } }),
    ]);

    if (!fromAcct || !toAcct) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    const transfer = await prisma.$transaction(async (tx) => {
      const count = await tx.fundTransfer.count({ where: { organizationId: ctx.organizationId } });
      const reference = `FTR-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      const outAmt = validated.amount;
      const inAmt =
        fromAcct.currency !== toAcct.currency
          ? mulDec(outAmt, validated.exchangeRate, 2)
          : outAmt;

      const created = await tx.fundTransfer.create({
        data: {
          organizationId: ctx.organizationId,
          reference,
          fromAccountId: fromAcct.id,
          toAccountId: toAcct.id,
          amount: outAmt,
          currency: fromAcct.currency || "BDT",
          exchangeRate: validated.exchangeRate,
          transferDate: validated.transferDate ? new Date(validated.transferDate) : new Date(),
          notes: validated.notes?.trim() || null,
          idempotencyKey: validated.idempotencyKey || null,
          createdBy: ctx.userId,
        },
      });

      const fromNext = subDec(fromAcct.currentBalance, outAmt, 2);
      const toNext = addDec(toAcct.currentBalance, inAmt, 2);

      await tx.cashAccount.update({ where: { id: fromAcct.id }, data: { currentBalance: fromNext } });
      await tx.cashAccount.update({ where: { id: toAcct.id }, data: { currentBalance: toNext } });

      // Transfers NEVER count as income or expense
      await tx.cashTransaction.create({
        data: {
          cashAccountId: fromAcct.id,
          type: "TRANSFER_OUT",
          amount: outAmt,
          balance: fromNext,
          referenceType: "FUND_TRANSFER",
          referenceId: created.id,
          notes: `Transfer ${reference} to ${toAcct.name}`,
          createdBy: ctx.userId,
        },
      });

      await tx.cashTransaction.create({
        data: {
          cashAccountId: toAcct.id,
          type: "TRANSFER_IN",
          amount: inAmt,
          balance: toNext,
          referenceType: "FUND_TRANSFER",
          referenceId: created.id,
          notes: `Transfer ${reference} from ${fromAcct.name}`,
          createdBy: ctx.userId,
        },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "FUND_TRANSFER",
          entityType: "FUND_TRANSFER",
          entityId: created.id,
          newValues: { reference, from: fromAcct.name, to: toAcct.name, amount: outAmt },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: transfer }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to transfer funds" }, { status: 400 });
  }
}
