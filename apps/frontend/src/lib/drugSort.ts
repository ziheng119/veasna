// Sorting the pharmacy's medication table by a column, done in the browser so it is instant and only
// changes this user's view. The default is Drug Name, A to Z.

import { Drug } from "@/lib/types/drug";
import { StockLevel, stockLevel, stockPercent } from "@/constants/drugUnits";

export type DrugSortKey = "drug_name" | "stock_count" | "reserved_count" | "available_count" | "status" | "last_updated_at";

export interface DrugSort {
  key: DrugSortKey;
  direction: "asc" | "desc";
}

export const DEFAULT_DRUG_SORT: DrugSort = { key: "drug_name", direction: "asc" };

// A new column starts A to Z, fewest first, most urgent status first, or most recently updated
// first; clicking the same column again flips it.
export function nextDrugSort(current: DrugSort, key: DrugSortKey): DrugSort {
  if (current.key === key) return { key, direction: current.direction === "asc" ? "desc" : "asc" };
  return { key, direction: key === "last_updated_at" ? "desc" : "asc" };
}

// How a column is sorted, in words: "A to Z", "fewest first".
export function describeDrugSort(sort: DrugSort): string {
  const ascending = sort.direction === "asc";
  switch (sort.key) {
    case "drug_name": return ascending ? "A to Z" : "Z to A";
    case "status": return ascending ? "out of stock first" : "in stock first";
    case "last_updated_at": return ascending ? "oldest first" : "most recent first";
    default: return ascending ? "fewest first" : "most first";
  }
}

export const availableCount = (drug: Drug) => drug.available_count ?? drug.stock_count;

const LEVEL_RANK: Record<StockLevel, number> = { out: 0, low: 1, medium: 2, ok: 3 };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function sortValue(drug: Drug, key: DrugSortKey): string | number {
  switch (key) {
    case "drug_name": return drug.drug_name.trim();
    case "stock_count": return drug.stock_count;
    case "reserved_count": return drug.reserved_count ?? 0;
    case "available_count": return availableCount(drug);
    // Out of stock, Low, Medium, In stock; within one, by how full it is (its percentage, or the
    // count for a drug without a total stock level).
    case "status": {
      const available = availableCount(drug);
      const level = drug.total_stock_level;
      return LEVEL_RANK[stockLevel(available, level)] * 1e7 + (stockPercent(available, level) ?? Math.min(available, 1e7 - 1));
    }
    case "last_updated_at": return new Date(drug.last_updated_at).getTime() || 0;
  }
}

// Sorted copy. Ties are broken by name, A to Z, so equal counts read in a predictable order.
export function sortDrugs(drugs: Drug[], sort: DrugSort): Drug[] {
  const flip = sort.direction === "asc" ? 1 : -1;
  return [...drugs].sort((a, b) => {
    const x = sortValue(a, sort.key), y = sortValue(b, sort.key);
    const order = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
    return order * flip || collator.compare(a.drug_name, b.drug_name);
  });
}
