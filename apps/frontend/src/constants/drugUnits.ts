// What a drug's stock is counted in, and the stock-level bands. The list and the percentages are
// shared with the backend (shared/drugUnits.json, apps/backend/utils/drugUnits.js), so the badge
// here and the counts on the Pharmacy dashboard agree.
import shared from "../../../../shared/drugUnits.json";

export type DrugUnit = "pills" | "bottles" | "tubes" | "inhalers" | "sachets";

export const DRUG_UNITS = shared.units as { id: DrugUnit; one: string; many: string }[];
const { lowPercent, mediumPercent, lowCountWithoutLevel } = shared.stockLevels;

export const isDrugUnit = (value: unknown): value is DrugUnit => DRUG_UNITS.some((unit) => unit.id === value);

/** The unit word for a count: "pill" for 1, "pills" otherwise; "" for a drug without a unit. */
export function unitWord(count: number, unit: string | null | undefined): string {
  const found = DRUG_UNITS.find((u) => u.id === unit);
  return found ? (count === 1 ? found.one : found.many) : "";
}

/** "20 pills", "1 bottle", or just "20" for a drug without a unit. */
export function formatQuantity(count: number, unit: string | null | undefined): string {
  const word = unitWord(count, unit);
  return word ? `${count} ${word}` : `${count}`;
}

export type StockLevel = "out" | "low" | "medium" | "ok";

/**
 * Where available stock stands. With a total stock level: Low up to 25% of it, Medium up to 50%,
 * In stock above. Without one (drugs added before levels): 20 or fewer is Low.
 */
export function stockLevel(available: number, totalStockLevel: number | null | undefined): StockLevel {
  if (available <= 0) return "out";
  if (!totalStockLevel) return available <= lowCountWithoutLevel ? "low" : "ok";
  if (available * 100 <= totalStockLevel * lowPercent) return "low";
  if (available * 100 <= totalStockLevel * mediumPercent) return "medium";
  return "ok";
}

/** Available stock as a whole percentage of the total stock level, or null without a level. */
export function stockPercent(available: number, totalStockLevel: number | null | undefined): number | null {
  return totalStockLevel ? Math.round((Math.max(available, 0) * 100) / totalStockLevel) : null;
}

/**
 * Stock totals by unit, in the units' order, e.g. ["5000 pills", "60 bottles", "7 without a unit"].
 * Units with nothing in stock are left out.
 */
export function stockByUnitParts(totals: { unit: string | null; total: number }[]): string[] {
  const sum = (unit: string | null) => totals.filter((t) => (t.unit ?? null) === unit).reduce((n, t) => n + t.total, 0);
  const parts = DRUG_UNITS.map((u) => ({ count: sum(u.id), unit: u.id }))
    .filter(({ count }) => count > 0)
    .map(({ count, unit }) => formatQuantity(count, unit));
  const without = sum(null);
  return without > 0 ? [...parts, `${without} without a unit`] : parts;
}
