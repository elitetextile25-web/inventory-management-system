import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { addDec, mulDec, subDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const CreateTxSchema = z.object({
  type: z.enum([
    "SALE_PAYMENT",
    "PURCHASE_PAYMENT",
    "EXPENSE_PAYMENT",
    "REFUND",
    "OPENING_BALANCE",
    "ADJUSTMENT",
  ]),
  customerId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  saleId: z.string().optional().nullable(),
  purchaseOrderId: z.string().optional().nullable(),
  cashAccountId: z.string().optional().nullable(),
  accountHeadId: z.string().optional().nullable(),
  method: z
    .enum(["CASH", "BANK", "CARD", "MOBILE_BANKING", "CHEQUE", "ACCOUNT_CREDIT", "OTHER"])
    .default("CASH"),
  currency: z.enum(["BDT", "RMB"]).default("BDT"),
  exchangeRate: z.coerce.number().positive().default(1),
  amount: z.coerce.number().positive("Amount must be greater than 0"),
  reference: z.string().optional().nullable(),
  paymentDate: z.string().optional(),
  notes: z.string().optional().nullable(),
  idempotencyKey: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("accounts", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const accountId = searchParams.get("cashAccountId");
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const type = searchParams.get("type");

  const where: any = { organizationId: ctx.organizationId };
  if (accountId && accountId !== "ALL") where.cashAccountId = accountId;
  if (type && type !== "ALL") where.type = type;
  if (from || to) {
    where.paymentDate = {};
    if (from) where.paymentDate.gte = new Date(`${from}T00:00:00.000Z`);
    if (to) where.paymentDate.lte = new Date(`${to}T23:59:59.999Z`);
  }

  const [accounts, heads, payments, transfers] = await Promise.all([
    prisma.cashAccount.findMany({
      where: { store: { organizationId: ctx.organizationId } },
      include: { accountHead: { select: { id: true, name: true, type: true } } },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    }),
    prisma.accountHead.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.payment.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true, currency: true } },
        sale: { select: { id: true, invoiceNumber: true } },
        purchaseOrder: { select: { id: true, orderNumber: true } },
        cashAccount: { select: { id: true, name: true, currency: true, type: true } },
        accountHead: { select: { id: true, name: true } },
      },
      orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.fundTransfer.findMany({
      where: { organizationId: ctx.organizationId },
      include: {
        fromAccount: { select: { id: true, name: true, currency: true } },
        toAccount: { select: { id: true, name: true, currency: true } },
      },
      orderBy: [{ transferDate: "desc" }, { createdAt: "desc" }],
      take: 100,
    }),
  ]);

  return NextResponse.json({
    accounts,
    heads,
    payments,
    transfers,
  });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));

  // Handle controlled reversal (never hard-delete posted transactions)
  if ((body.action || "").toUpperCase() === "REVERSE") {
    const authRes = await requirePermission("accounts", "reverse");
    if (!authRes.ok) return authRes.response;
    const { ctx } = authRes;

    const paymentId = body.paymentId;
    const reason = body.reason?.trim() || "Controlled reversal entry";
    if (!paymentId) return NextResponse.json({ error: "paymentId is required" }, { status: 400 });

    const orig = await prisma.payment.findFirst({
      where: { id: paymentId, organizationId: ctx.organizationId },
    });
    if (!orig) return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    if (orig.status === "VOIDED") {
      return NextResponse.json({ error: "Transaction was already reversed" }, { status: 409 });
    }

    const rev = await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: orig.id },
        data: { status: "VOIDED", reversalReason: reason },
      });

      const reversal = await tx.payment.create({
        data: {
          organizationId: ctx.organizationId,
          storeId: orig.storeId,
          customerId: orig.customerId,
          supplierId: orig.supplierId,
          saleId: orig.saleId,
          purchaseOrderId: orig.purchaseOrderId,
          cashAccountId: orig.cashAccountId,
          accountHeadId: orig.accountHeadId,
          type: "REVERSAL",
          method: orig.method,
          currency: orig.currency,
          exchangeRate: orig.exchangeRate,
          amount: orig.amount,
          bdtAmount: orig.bdtAmount,
          reference: `REV-${orig.reference || orig.id.slice(-6).toUpperCase()}`,
          paymentDate: new Date(),
          status: "COMPLETED",
          reversedPaymentId: orig.id,
          reversalReason: reason,
          notes: `Reversal of ${orig.reference || orig.id}: ${reason}`,
          createdBy: ctx.userId,
        },
      });

      // Reverse cash account impact
      const isInflow = orig.type === "SALE_PAYMENT" || orig.type === "LOAN_IN";
      if (orig.cashAccountId) {
        const acct = await tx.cashAccount.findUnique({ where: { id: orig.cashAccountId } });
        if (acct) {
          const bdtVal = toNumber(orig.bdtAmount ?? mulDec(orig.amount, orig.exchangeRate || 1));
          const delta = acct.currency === "RMB" ? toNumber(orig.amount) : bdtVal;
          const nextBal = isInflow ? subDec(acct.currentBalance, delta, 2) : addDec(acct.currentBalance, delta, 2);
          await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: nextBal } });
          await tx.cashTransaction.create({
            data: {
              cashAccountId: acct.id,
              type: isInflow ? "OUT" : "IN",
              amount: delta,
              balance: nextBal,
              referenceType: "PAYMENT_REVERSAL",
              referenceId: reversal.id,
              notes: `Reversed ${orig.reference || orig.id}: ${reason}`,
              createdBy: ctx.userId,
            },
          });
        }
      }

      // Reverse linked Sale or PO paid/due amounts
      if (orig.saleId) {
        const s = await tx.sales.findUnique({ where: { id: orig.saleId } });
        if (s) {
          const newPaid = Math.max(0, subDec(s.paidAmount, orig.amount, 2));
          const newDue = Math.max(0, subDec(s.grandTotal, newPaid, 2));
          await tx.sales.update({
            where: { id: s.id },
            data: {
              paidAmount: newPaid,
              dueAmount: newDue,
              status: newPaid === 0 ? "CONFIRMED" : "PARTIALLY_PAID",
            },
          });
        }
      }

      if (orig.purchaseOrderId) {
        const po = await tx.purchaseOrder.findUnique({ where: { id: orig.purchaseOrderId } });
        if (po) {
          const newPaid = Math.max(0, subDec(po.paidAmount, orig.amount, 2));
          const newDue = Math.max(0, subDec(po.grandTotal, newPaid, 2));
          await tx.purchaseOrder.update({
            where: { id: po.id },
            data: {
              paidAmount: newPaid,
              dueAmount: newDue,
              status: newPaid === 0 ? "ORDERED" : "PARTIALLY_PAID",
            },
          });
        }
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "PAYMENT_REVERSED",
          entityType: "PAYMENT",
          entityId: orig.id,
          newValues: { reversalId: reversal.id, reason, amount: toNumber(orig.amount) },
        },
        tx
      );

      return reversal;
    });

    return NextResponse.json({ success: true, data: rev });
  }

  // Create new transaction (Receipt / Payment)
  const authRes = await requirePermission("accounts", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const validated = CreateTxSchema.parse(body);

    if (validated.idempotencyKey) {
      const dup = await prisma.payment.findUnique({ where: { idempotencyKey: validated.idempotencyKey } });
      if (dup) return NextResponse.json({ success: true, data: dup, duplicatePrevented: true });
    }

    const defaultRate = validated.currency === "RMB" ? await getDefaultRmbToBdtRate(ctx.organizationId) : 1;
    const rate = validated.currency === "RMB" ? toNumber(validated.exchangeRate, defaultRate) : 1;
    const bdtAmount = mulDec(validated.amount, rate, 2);

    const payment = await prisma.$transaction(async (tx) => {
      const ref =
        validated.reference?.trim() ||
        `TXN-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`;

      const created = await tx.payment.create({
        data: {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          customerId: validated.customerId || null,
          supplierId: validated.supplierId || null,
          saleId: validated.saleId || null,
          purchaseOrderId: validated.purchaseOrderId || null,
          cashAccountId: validated.cashAccountId || null,
          accountHeadId: validated.accountHeadId || null,
          type: validated.type,
          method: validated.method,
          currency: validated.currency,
          exchangeRate: rate,
          amount: validated.amount,
          bdtAmount,
          reference: ref,
          paymentDate: validated.paymentDate ? new Date(validated.paymentDate) : new Date(),
          status: "COMPLETED",
          idempotencyKey: validated.idempotencyKey || null,
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
        },
      });

      const isInflow = validated.type === "SALE_PAYMENT" || validated.type === "OPENING_BALANCE";

      // Update CashAccount & create CashTransaction
      if (validated.cashAccountId) {
        const acct = await tx.cashAccount.findUnique({ where: { id: validated.cashAccountId } });
        if (acct) {
          const delta = acct.currency === "RMB" ? validated.amount : bdtAmount;
          const nextBal = isInflow
            ? addDec(acct.currentBalance, delta, 2)
            : subDec(acct.currentBalance, delta, 2);
          await tx.cashAccount.update({
            where: { id: acct.id },
            data: { currentBalance: nextBal },
          });
          await tx.cashTransaction.create({
            data: {
              cashAccountId: acct.id,
              type: isInflow ? "IN" : "OUT",
              amount: delta,
              balance: nextBal,
              referenceType: validated.type,
              referenceId: created.id,
              notes: validated.notes?.trim() || `${validated.type} Ref: ${ref}`,
              createdBy: ctx.userId,
            },
          });
        }
      }

      // Allocate to Sale Invoice (update paid/due without recognizing duplicate revenue!)
      if (validated.type === "SALE_PAYMENT" && validated.customerId) {
        if (validated.saleId) {
          const sale = await tx.sales.findUnique({ where: { id: validated.saleId } });
          if (sale) {
            const newPaid = Math.min(toNumber(sale.grandTotal), addDec(sale.paidAmount, validated.amount, 2));
            const newDue = Math.max(0, subDec(sale.grandTotal, newPaid, 2));
            await tx.sales.update({
              where: { id: sale.id },
              data: {
                paidAmount: newPaid,
                dueAmount: newDue,
                status: newDue <= 0 ? "PAID" : "PARTIALLY_PAID",
              },
            });
            await tx.paymentAllocation.create({
              data: { paymentId: created.id, saleId: sale.id, amount: validated.amount },
            });
          }
        }
        await tx.customerTransaction.create({
          data: {
            customerId: validated.customerId,
            type: "PAYMENT",
            amount: validated.amount,
            referenceId: created.id,
            notes: `Receipt ${ref}${validated.saleId ? "" : " (Account collection)"}`,
            createdBy: ctx.userId,
          },
        });
      }

      // Allocate to Supplier / PO
      if (validated.type === "PURCHASE_PAYMENT" && validated.supplierId) {
        if (validated.purchaseOrderId) {
          const po = await tx.purchaseOrder.findUnique({ where: { id: validated.purchaseOrderId } });
          if (po) {
            const newPaid = Math.min(toNumber(po.grandTotal), addDec(po.paidAmount, validated.amount, 2));
            const newDue = Math.max(0, subDec(po.grandTotal, newPaid, 2));
            await tx.purchaseOrder.update({
              where: { id: po.id },
              data: {
                paidAmount: newPaid,
                dueAmount: newDue,
                status: newDue <= 0 ? "PAID" : "PARTIALLY_PAID",
              },
            });
            await tx.paymentAllocation.create({
              data: { paymentId: created.id, purchaseOrderId: po.id, amount: validated.amount },
            });
          }
        }
        await tx.supplierTransaction.create({
          data: {
            supplierId: validated.supplierId,
            type: "PAYMENT",
            amount: validated.amount,
            currency: validated.currency,
            exchangeRate: rate,
            bdtAmount,
            referenceId: created.id,
            notes: `Payment ${ref} (${validated.currency} @ ${rate})`,
            createdBy: ctx.userId,
          },
        });
      }

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "PAYMENT_RECORDED",
          entityType: "PAYMENT",
          entityId: created.id,
          newValues: {
            type: validated.type,
            currency: validated.currency,
            exchangeRate: rate,
            amount: validated.amount,
            bdtAmount,
            reference: ref,
          },
        },
        tx
      );

      return created;
    });

    return NextResponse.json({ success: true, data: payment }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to record transaction" }, { status: 400 });
  }
}
