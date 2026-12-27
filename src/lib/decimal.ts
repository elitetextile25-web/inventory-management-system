/**
 * Decimal-safe arithmetic helpers for financial, exchange-rate, and inventory calculations.
 * Uses integer scaling to avoid IEEE-754 floating-point drift.
 */

export type NumericInput = number | string | { toString(): string } | null | undefined;

export function toNumber(value: NumericInput, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = typeof value === "number" ? value : parseFloat(value.toString());
  return Number.isFinite(n) ? n : fallback;
}

export function roundTo(value: NumericInput, decimals = 2): number {
  const num = toNumber(value, 0);
  const factor = Math.pow(10, decimals);
  return Math.round((num + Number.EPSILON * (num >= 0 ? 1 : -1)) * factor) / factor;
}

export function addDec(a: NumericInput, b: NumericInput, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return (Math.round(toNumber(a) * factor) + Math.round(toNumber(b) * factor)) / factor;
}

export function subDec(a: NumericInput, b: NumericInput, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return (Math.round(toNumber(a) * factor) - Math.round(toNumber(b) * factor)) / factor;
}

export function mulDec(a: NumericInput, b: NumericInput, decimals = 2): number {
  return roundTo(toNumber(a) * toNumber(b), decimals);
}

export function divDec(a: NumericInput, b: NumericInput, decimals = 4): number {
  const denom = toNumber(b);
  if (denom === 0) return 0;
  return roundTo(toNumber(a) / denom, decimals);
}

export function sumDec(values: NumericInput[], decimals = 2): number {
  const factor = Math.pow(10, decimals);
  const totalInt = values.reduce<number>((acc, v) => acc + Math.round(toNumber(v) * factor), 0);
  return totalInt / factor;
}

/**
 * Allocates `totalCost` across items proportional to their `weight` (value, qty, or weight),
 * reconciling any rounding remainder onto the largest-share (or last) item so that
 * sum(allocated) === roundTo(totalCost, decimals) exactly.
 */
export function allocateCostExact<T extends { weight: number }>(
  totalCost: number,
  items: T[],
  decimals = 2
): (T & { share: number; allocatedTotal: number })[] {
  const targetTotal = roundTo(totalCost, decimals);
  if (items.length === 0) return [];

  const totalWeight = items.reduce((s, item) => s + Math.max(0, toNumber(item.weight)), 0);
  const factor = Math.pow(10, decimals);
  const targetCents = Math.round(targetTotal * factor);

  if (totalWeight <= 0) {
    // Fallback to equal split if weights are all zero
    const baseCents = Math.floor(targetCents / items.length);
    let rem = targetCents - baseCents * items.length;
    return items.map((item) => {
      const extra = rem > 0 ? 1 : rem < 0 ? -1 : 0;
      if (rem > 0) rem -= 1;
      else if (rem < 0) rem += 1;
      return {
        ...item,
        share: roundTo(1 / items.length, 6),
        allocatedTotal: (baseCents + extra) / factor,
      };
    });
  }

  const raw = items.map((item, idx) => {
    const share = Math.max(0, toNumber(item.weight)) / totalWeight;
    const exactCents = targetCents * share;
    const floored = Math.floor(exactCents);
    return {
      idx,
      item,
      share: roundTo(share, 6),
      floored,
      fraction: exactCents - floored,
    };
  });

  const allocatedSoFar = raw.reduce((s, r) => s + r.floored, 0);
  let remainder = targetCents - allocatedSoFar;

  // Distribute remainder by largest fractional part (Hamilton / largest-remainder method)
  const byFraction = [...raw].sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; i < byFraction.length && remainder !== 0; i++) {
    const step = remainder > 0 ? 1 : -1;
    byFraction[i].floored += step;
    remainder -= step;
  }

  return raw.map((r) => ({
    ...r.item,
    share: r.share,
    allocatedTotal: r.floored / factor,
  }));
}
