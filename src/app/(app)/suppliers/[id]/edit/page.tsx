import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { SupplierForm } from "@/components/suppliers/supplier-form";
import { serializeData } from "@/lib/utils";

export const metadata = { title: "Edit Supplier — Business Ledger" };

export default async function EditSupplierPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  const organizationId = (session?.user as any)?.organizationId;
  const { id } = await params;

  const supplier = await prisma.supplier.findFirst({
    where: { id, organizationId },
  });
  if (!supplier) notFound();

  return <SupplierForm initialData={serializeData(supplier)} />;
}
