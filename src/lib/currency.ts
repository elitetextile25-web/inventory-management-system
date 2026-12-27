import { prisma } from "@/lib/db";
import { mulDec, roundTo, toNumber } from "@/lib/decimal";

export type SupportedCurrency = "BDT" | "RMB";

export function formatMoney(
  amount: number | string | null | undefined,
  currency: string = "BDT",
  decimals = 2
): string {
  const code = (currency || "BDT").toUpperCase();
  const num = toNumber(amount, 0);
  const formatted = num.toLocaleString("en-BD", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (code === "RMB" || code === "CNY") {
    return `RMB ¥${formatted}`;
  }
  return `BDT ৳${formatted}`;
}

export function formatDualAmount(
  amount: number | string,
  currency: string,
  exchangeRate: number | string,
  bdtSnapshot?: number | string | null
): {
  primary: string;
  bdtEquivalent: string | null;
  rateLabel: string | null;
} {
  const code = (currency || "BDT").toUpperCase();
  if (code === "BDT") {
    return {
      primary: formatMoney(amount, "BDT"),
      bdtEquivalent: null,
      rateLabel: null,
    };
  }
  const rate = toNumber(exchangeRate, 1);
  const bdt =
    bdtSnapshot !== null && bdtSnapshot !== undefined
      ? toNumber(bdtSnapshot)
      : mulDec(amount, rate, 2);
  return {
    primary: formatMoney(amount, code),
    bdtEquivalent: formatMoney(bdt, "BDT"),
    rateLabel: `1 ${code} = ${roundTo(rate, 4)} BDT`,
  };
}

export async function getDefaultRmbToBdtRate(organizationId: string): Promise<number> {
  const latestDefault = await prisma.exchangeRate.findFirst({
    where: {
      organizationId,
      fromCurrency: "RMB",
      toCurrency: "BDT",
      isDefault: true,
    },
    orderBy: { effectiveDate: "desc" },
  });
  if (latestDefault) return toNumber(latestDefault.rate, 17);

  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { defaultExchangeRate: true },
  });
  return toNumber(org?.defaultExchangeRate, 17);
}
