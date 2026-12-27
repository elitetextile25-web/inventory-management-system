import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { mulDec, subDec, sumDec } from "@/lib/decimal";
import { z } from "zod";

const CreateMemoSchema = z.object({
  customerId: z.string().optional().nullable(),
  memoDate: z.string().optional(),
  status: z.enum(["DRAFT", "CONFIRMED"]).default("DRAFT"),
  discountAmount: z.coerce.number().min(0).default(0),
  notes: z.string().optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.coerce.number().positive(),
        unitPrice: z.coerce.number().min(0),
        discountAmount: z.coerce.number().min(0).default(0),
        productName: z.string(),
        productSku: z.string(),
      })
    )
    .min(1, "At least one product item is required"),
});

export async function GET(req: Request) {
  const authRes = await requirePermission("memos", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  const where: any = { organizationId: ctx.organizationId };
  if (status && status !== "ALL") where.status = status;

  const memos = await prisma.memo.findMany({
    where,
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      items: true,
    },
    orderBy: [{ memoDate: "desc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({ data: memos });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("memos", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = CreateMemoSchema.parse(body);

    const lineTotals = validated.items.map((item) =>
      Math.max(0, subDec(mulDec(item.quantity, item.unitPrice, 4), item.discountAmount || 0, 2))
    );
    const subtotal = sumDec(lineTotals, 2);
    const grandTotal = Math.max(0, subDec(subtotal, validated.discountAmount || 0, 2));

    const memo = await prisma.$transaction(async (tx) => {
      const count = await tx.memo.count({ where: { organizationId: ctx.organizationId } });
      const memoNumber = `MEM-${new Date().getFullYear()}-${String(count + 1).padStart(4, "0")}`;

      const created = await tx.memo.create({
        data: {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          customerId: validated.customerId || null,
          memoNumber,
          memoDate: validated.memoDate ? new Date(validated.memoDate) : new Date(),
          status: validated.status,
          subtotal,
          discountAmount: validated.discountAmount,
          grandTotal,
          notes: validated.notes?.trim() || null,
          createdBy: ctx.userId,
          items: {
            create: validated.items.map((item, idx) => ({
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: item.discountAmount,
              lineTotal: lineTotals[idx],
              productName: item.productName,
              productSku: item.productSku,
            })),
          },
        },
        include: { items: true, customer: true },
      });

      await logAudit(
        {
          organizationId: ctx.organizationId,
          storeId: ctx.storeId,
          actorId: ctx.userId,
          action: "MEMO_CREATED",
          entityType: "MEMO",
          entityId: created.id,
          newValues: { memoNumber, status: created.status, grandTotal },
        },
        tx
      );

      return created;
    });

    // Note: Memos NEVER deduct stock or post revenue until explicitly converted to a Sales Invoice.
    return NextResponse.json({ success: true, data: memo }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to create memo" }, { status: 400 });
  }
}
