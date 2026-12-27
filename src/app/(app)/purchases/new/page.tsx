import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { NewPurchaseClient } from "@/components/purchases/new-purchase-client";
import { serializeData } from "@/lib/utils";
import { getDefaultRmbToBdtRate } from "@/lib/currency";

export const metadata = {
  title: "New Purchase Order — FabricPro",
  description: "Record a new fabric purchase or mill order",
};

export default async function NewPurchasePage({
  searchParams,
}: {
  searchParams?: Promise<{ sourceId?: string; locationId?: string }>;
}) {
  const session = await auth();
  const organizationId = (session?.user as any)?.organizationId;
  const storeId = (session?.user as any)?.storeId;
  const sp = searchParams ? await searchParams : {};

  const [products, suppliers, purchaseSources, storageLocations, orderCount, defaultRmbRate] = await Promise.all([
    prisma.product.findMany({
      where: { organizationId, status: "ACTIVE" },
      include: {
        unit: { select: { name: true, abbreviation: true } },
        category: { select: { name: true } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.supplier.findMany({
      where: { organizationId, isActive: true },
      select: { id: true, name: true, company: true, phone: true, currency: true, country: true },
      orderBy: { name: "asc" },
    }),
    prisma.purchaseSource.findMany({
      where: { organizationId, status: "ACTIVE" },
      select: { id: true, sourceName: true, sourceCode: true, sourceType: true, country: true },
      orderBy: { sourceName: "asc" },
    }),
    prisma.storageLocation.findMany({
      where: { organizationId, status: "ACTIVE" },
      select: { id: true, name: true, code: true, type: true },
      orderBy: { name: "asc" },
    }),
    prisma.purchaseOrder.count({
      where: { storeId },
    }),
    getDefaultRmbToBdtRate(organizationId),
  ]);

  const year = new Date().getFullYear();
  const nextNumber = String(orderCount + 1).padStart(4, "0");
  const defaultOrderNumber = `PO-${year}-${nextNumber}`;

  return (
    <NewPurchaseClient
      products={serializeData(products) as any}
      suppliers={serializeData(suppliers) as any}
      purchaseSources={serializeData(purchaseSources) as any}
      storageLocations={serializeData(storageLocations) as any}
      defaultOrderNumber={defaultOrderNumber}
      defaultRmbRate={defaultRmbRate}
      initialSourceId={sp?.sourceId}
      initialLocationId={sp?.locationId}
    />
  );
}
