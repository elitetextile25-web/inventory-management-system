import { prisma } from "@/lib/db";

export interface AuditInput {
  organizationId: string;
  storeId?: string | null;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValues?: any;
  newValues?: any;
}

export async function logAudit(
  input: AuditInput,
  tx?: any
): Promise<void> {
  const db = tx || prisma;
  try {
    await db.auditLog.create({
      data: {
        organizationId: input.organizationId,
        storeId: input.storeId || null,
        actorId: input.actorId || null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId || null,
        oldValues: input.oldValues ?? undefined,
        newValues: input.newValues ?? undefined,
      },
    });
  } catch (err) {
    console.warn("Audit log write skipped:", err);
  }
}
