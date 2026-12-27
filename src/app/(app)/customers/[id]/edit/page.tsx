import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { CustomerForm } from "@/components/customers/customer-form";
import { serializeData } from "@/lib/utils";

export const metadata = { title: "Edit Customer — Business Ledger" };

export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await auth();
  const organizationId = (session?.user as any)?.organizationId;
  const { id } = await params;

  const customer = await prisma.customer.findFirst({
    where: { id, organizationId },
  });
  if (!customer) notFound();

  return <CustomerForm initialData={serializeData(customer)} />;
}
