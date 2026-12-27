import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { getDefaultRmbToBdtRate } from "@/lib/currency";
import { toNumber } from "@/lib/decimal";
import { z } from "zod";

const RateSchema = z.object({
  fromCurrency: z.string().default("RMB"),
  toCurrency: z.string().default("BDT"),
  rate: z.coerce.number().positive("Exchange rate must be greater than 0"),
  effectiveDate: z.string().optional(),
  isDefault: z.boolean().default(true),
  notes: z.string().optional().nullable(),
});

export async function GET() {
  const authRes = await requirePermission("settings", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const [defaultRate, history] = await Promise.all([
    getDefaultRmbToBdtRate(ctx.organizationId),
    prisma.exchangeRate.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }],
      take: 50,
    }),
  ]);

  return NextResponse.json({
    defaultRmbToBdt: defaultRate,
    history: history.map((h) => ({ ...h, rate: toNumber(h.rate) })),
  });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("settings", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = RateSchema.parse(body);

    const created = await prisma.$transaction(async (tx) => {
      if (validated.isDefault) {
        await tx.exchangeRate.updateMany({
          where: {
            organizationId: ctx.organizationId,
            fromCurrency: validated.fromCurrency,
            toCurrency: validated.toCurrency,
          },
          data: { isDefault: false },
        });
        await tx.organization.update({
          where: { id: ctx.organizationId },
          data: { defaultExchangeRate: validated.rate },
        });
      }

      const rateRow = await tx.exchangeRate.create({
        data: {
          organizationId: ctx.organizationId,
          fromCurrency: validated.fromCurrency.toUpperCase(),
          toCurrency: validated.toCurrency.toUpperCase(),
          rate: validated.rate,
          effectiveDate: validated.effectiveDate ? new Date(validated.effectiveDate) : new Date(),
          isDefault: validated.isDefault,
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
        },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "EXCHANGE_RATE_UPDATED",
          entityType: "EXCHANGE_RATE",
          entityId: rateRow.id,
          newValues: {
            pair: `${rateRow.fromCurrency}/${rateRow.toCurrency}`,
            rate: validated.rate,
            isDefault: validated.isDefault,
          },
        },
        tx
      );

      return rateRow;
    });

    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to update exchange rate" }, { status: 500 });
  }
}
