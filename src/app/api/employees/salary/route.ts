import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { addDec, subDec, sumDec, toNumber } from "@/lib/decimal";

export async function POST(req: Request) {
  const authRes = await requirePermission("employees", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const action = (body.action || "").toUpperCase();

    if (action === "ADVANCE") {
      const emp = await prisma.employee.findFirst({
        where: { id: body.employeeId, organizationId: ctx.organizationId },
      });
      if (!emp) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
      const amt = toNumber(body.amount);
      if (amt <= 0) return NextResponse.json({ error: "Advance amount must be positive" }, { status: 400 });

      const adv = await prisma.$transaction(async (tx) => {
        const created = await tx.salaryAdvance.create({
          data: {
            employeeId: emp.id,
            amount: amt,
            advanceDate: body.advanceDate ? new Date(body.advanceDate) : new Date(),
            cashAccountId: body.cashAccountId || null,
            paymentMethod: body.paymentMethod || "CASH",
            notes: body.notes?.trim() || "Salary advance",
            createdBy: ctx.userId,
          },
        });

        if (body.cashAccountId) {
          const acct = await tx.cashAccount.findUnique({ where: { id: body.cashAccountId } });
          if (acct) {
            const nextBal = subDec(acct.currentBalance, amt, 2);
            await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: nextBal } });
            await tx.cashTransaction.create({
              data: {
                cashAccountId: acct.id,
                type: "OUT",
                amount: amt,
                balance: nextBal,
                referenceType: "SALARY_ADVANCE",
                referenceId: created.id,
                notes: `Salary advance to ${emp.name}`,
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
            action: "SALARY_ADVANCE_GIVEN",
            entityType: "EMPLOYEE",
            entityId: emp.id,
            newValues: { employee: emp.name, amount: amt },
          },
          tx
        );

        return created;
      });

      return NextResponse.json({ success: true, data: adv }, { status: 201 });
    }

    if (action === "GENERATE") {
      const salaryMonth = body.salaryMonth;
      if (!salaryMonth || !/^\d{4}-\d{2}$/.test(salaryMonth)) {
        return NextResponse.json({ error: "salaryMonth must be YYYY-MM" }, { status: 400 });
      }

      const employees = await prisma.employee.findMany({
        where: {
          organizationId: ctx.organizationId,
          isActive: true,
          ...(body.employeeId ? { id: body.employeeId } : {}),
        },
        include: {
          salaryAdvances: { where: { isSettled: false } },
        },
      });

      const createdRecords = [];
      for (const emp of employees) {
        const existing = await prisma.salaryRecord.findUnique({
          where: { employeeId_salaryMonth: { employeeId: emp.id, salaryMonth } },
        });
        if (existing) continue;

        const gross = toNumber(emp.baseSalary);
        const advTotal = sumDec(emp.salaryAdvances.map((a) => a.amount));
        const net = Math.max(0, subDec(gross, advTotal, 2));

        const rec = await prisma.salaryRecord.create({
          data: {
            employeeId: emp.id,
            salaryMonth,
            grossSalary: gross,
            advanceDeduct: advTotal,
            otherDeduct: 0,
            bonus: 0,
            netPayable: net,
            status: "GENERATED",
            createdBy: ctx.userId,
          },
        });
        createdRecords.push(rec);
      }

      return NextResponse.json({
        success: true,
        generatedCount: createdRecords.length,
        data: createdRecords,
      });
    }

    if (action === "PAY") {
      const rec = await prisma.salaryRecord.findFirst({
        where: { id: body.salaryRecordId, employee: { organizationId: ctx.organizationId } },
        include: { employee: true },
      });
      if (!rec) return NextResponse.json({ error: "Salary record not found" }, { status: 404 });
      if (rec.status === "PAID") {
        return NextResponse.json(
          { error: `Salary for ${rec.employee.name} (${rec.salaryMonth}) was already paid.` },
          { status: 409 }
        );
      }

      const paid = await prisma.$transaction(async (tx) => {
        const netAmt = toNumber(rec.netPayable);
        const updated = await tx.salaryRecord.update({
          where: { id: rec.id },
          data: {
            status: "PAID",
            paidDate: body.paidDate ? new Date(body.paidDate) : new Date(),
            cashAccountId: body.cashAccountId || null,
            paymentMethod: body.paymentMethod || "CASH",
            notes: body.notes?.trim() || null,
          },
        });

        await tx.salaryAdvance.updateMany({
          where: { employeeId: rec.employeeId, isSettled: false },
          data: { isSettled: true },
        });

        if (netAmt > 0) {
          await tx.payment.create({
            data: {
              organizationId: ctx.organizationId,
              storeId: ctx.storeId,
              cashAccountId: body.cashAccountId || null,
              type: "SALARY",
              method: body.paymentMethod || "CASH",
              currency: "BDT",
              exchangeRate: 1,
              amount: netAmt,
              bdtAmount: netAmt,
              reference: `SAL-${rec.salaryMonth}-${rec.employee.employeeCode}`,
              status: "COMPLETED",
              notes: `Salary ${rec.salaryMonth} for ${rec.employee.name}`,
              createdBy: ctx.userId,
            },
          });

          if (body.cashAccountId) {
            const acct = await tx.cashAccount.findUnique({ where: { id: body.cashAccountId } });
            if (acct) {
              const nextBal = subDec(acct.currentBalance, netAmt, 2);
              await tx.cashAccount.update({ where: { id: acct.id }, data: { currentBalance: nextBal } });
              await tx.cashTransaction.create({
                data: {
                  cashAccountId: acct.id,
                  type: "OUT",
                  amount: netAmt,
                  balance: nextBal,
                  referenceType: "SALARY",
                  referenceId: rec.id,
                  notes: `Salary ${rec.salaryMonth} — ${rec.employee.name}`,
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
            action: "SALARY_PAID",
            entityType: "SALARY_RECORD",
            entityId: rec.id,
            newValues: { employee: rec.employee.name, month: rec.salaryMonth, netPayable: netAmt },
          },
          tx
        );

        return updated;
      });

      return NextResponse.json({ success: true, data: paid });
    }

    return NextResponse.json({ error: "Unknown salary action" }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "Salary operation failed" }, { status: 400 });
  }
}
