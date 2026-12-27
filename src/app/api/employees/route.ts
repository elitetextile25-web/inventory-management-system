import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { logAudit } from "@/lib/audit";
import { sumDec, toNumber } from "@/lib/decimal";
import { z } from "zod";

const EmployeeSchema = z.object({
  name: z.string().min(1, "Employee name is required").trim(),
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  designation: z.string().optional().nullable(),
  department: z.string().optional().nullable(),
  baseSalary: z.coerce.number().min(0).default(0),
  joiningDate: z.string().optional(),
  address: z.string().optional().nullable(),
});

export async function GET() {
  const authRes = await requirePermission("employees", "view");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  const employees = await prisma.employee.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      salaryRecords: { orderBy: { salaryMonth: "desc" } },
      salaryAdvances: { orderBy: { advanceDate: "desc" } },
    },
    orderBy: { name: "asc" },
  });

  const enriched = employees.map((e) => {
    const totalPaidSalary = sumDec(
      e.salaryRecords.filter((s) => s.status === "PAID").map((s) => s.netPayable)
    );
    const pendingAdvances = sumDec(
      e.salaryAdvances.filter((a) => !a.isSettled).map((a) => a.amount)
    );
    return {
      ...e,
      baseSalary: toNumber(e.baseSalary),
      totalPaidSalary,
      pendingAdvances,
    };
  });

  return NextResponse.json({ data: enriched });
}

export async function POST(req: Request) {
  const authRes = await requirePermission("employees", "create");
  if (!authRes.ok) return authRes.response;
  const { ctx } = authRes;

  try {
    const body = await req.json();
    const validated = EmployeeSchema.parse(body);

    const count = await prisma.employee.count({ where: { organizationId: ctx.organizationId } });
    const employeeCode = `EMP-${String(count + 1).padStart(4, "0")}`;

    const employee = await prisma.employee.create({
      data: {
        organizationId: ctx.organizationId,
        employeeCode,
        name: validated.name,
        phone: validated.phone?.trim() || null,
        email: validated.email?.trim() || null,
        designation: validated.designation?.trim() || null,
        department: validated.department?.trim() || null,
        baseSalary: validated.baseSalary,
        joiningDate: validated.joiningDate ? new Date(validated.joiningDate) : new Date(),
        address: validated.address?.trim() || null,
      },
    });

    await logAudit({
      organizationId: ctx.organizationId,
      storeId: ctx.storeId,
      actorId: ctx.userId,
      action: "EMPLOYEE_CREATED",
      entityType: "EMPLOYEE",
      entityId: employee.id,
      newValues: { employeeCode, name: employee.name, baseSalary: validated.baseSalary },
    });

    return NextResponse.json({ success: true, data: employee }, { status: 201 });
  } catch (err: any) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || "Validation failed" }, { status: 400 });
    }
    return NextResponse.json({ error: err.message || "Failed to add employee" }, { status: 400 });
  }
}
