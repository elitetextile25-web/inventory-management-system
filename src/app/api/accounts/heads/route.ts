import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { z } from "zod";

const HeadSchema = z.object({
  code: z.string().optional().nullable(),
  name: z.string().min(1).trim(),
  type: z.enum(["INCOME", "EXPENSE", "ASSET", "LIABILITY", "EQUITY"]),
  description: z.string().optional().nullable(),
});

export async function GET() {
  const authRes = await requirePermission("accounts", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const heads = await prisma.accountHead.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ type: "asc" }, { name: "asc" }],
  });
  return NextResponse.json({ data: heads });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("settings", "edit");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = HeadSchema.parse(body);
    const head = await prisma.accountHead.create({
      data: {
        organizationId: ctx.organizationId,
        code: validated.code?.trim() || null,
        name: validated.name,
        type: validated.type,
        description: validated.description?.trim() || null,
      },
    });
    return NextResponse.json({ success: true, data: head }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to create account head" }, { status: 400 });
  }
}
