"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Drug } from "@/lib/types/drug";
import { DrugIcon } from "@/assets/icons";
import { SortableColumn, SortableTableHead, useStickyTableHead } from "@/components/shared/SortableTableHead";
import { StockStatusBadge } from "@/components/pharmacy/StockStatusBadge";
import { availableCount, DEFAULT_DRUG_SORT, describeDrugSort, DrugSort, DrugSortKey, nextDrugSort, sortDrugs } from "@/lib/drugSort";
import { STABLE_SCROLLBAR } from "@/lib/pageLayout";
import { cn } from "@/lib/utils";
import { formatQuantity } from "@/constants/drugUnits";

// Fixed widths that fit each label and its arrow; Drug Name takes the rest.
const COLUMNS: SortableColumn<DrugSortKey>[] = [
  { key: "drug_name", label: "Drug Name" },
  { key: "stock_count", label: "In Stock", width: "w-[128px]" },
  { key: "reserved_count", label: "Reserved", width: "w-[140px]", hint: "held for waiting prescriptions" },
  { key: "available_count", label: "Available", width: "w-[140px]", hint: "left to prescribe" },
  { key: "status", label: "Status", width: "w-[136px]" },
  { key: "last_updated_at", label: "Last Updated", width: "w-[168px]" },
];

// Lined up with the header labels (the header cell's padding plus its button's).
const FIRST_CELL = "py-4 pl-6 pr-5";
const CELL = "px-5 py-4";

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * The pharmacy's medications, like the Patient List: the column headers stay in place while the
 * rows scroll, and clicking one sorts by it (again to reverse).
 */
export function MedicationTable({ drugs, isLoading }: { drugs: Drug[]; isLoading: boolean }) {
  // Kept in this page only: sorting is instant and doesn't change anyone else's view.
  const [sort, setSort] = useState<DrugSort>(DEFAULT_DRUG_SORT);
  const rows = useMemo(() => sortDrugs(drugs, sort), [drugs, sort]);
  const { scrollRef, headRef } = useStickyTableHead();

  return (
    // The table is the block itself, like the Patient List: no title, sized to its rows and
    // scrolling once it reaches the page bottom.
    <div aria-label="All medications" role="region"
      className="bg-card border border-border rounded-xl shadow-sm overflow-hidden xl:flex xl:min-h-0 xl:max-h-full xl:flex-col">
      <div ref={scrollRef} className={cn("scroll-below-head overflow-x-auto xl:min-h-0 xl:overflow-y-auto", STABLE_SCROLLBAR)}>
        <table className="w-full min-w-[880px] table-fixed">
          <caption className="sr-only">
            Medications sorted by {COLUMNS.find((column) => column.key === sort.key)?.label}, {describeDrugSort(sort)}
          </caption>
          <SortableTableHead columns={COLUMNS} sort={sort} onSort={(key) => setSort(nextDrugSort(sort, key))} headRef={headRef} />
          <tbody className="bg-card divide-y divide-border">
            {rows.map((drug) => (
              <tr key={drug.id} className="hover:bg-accent/50 transition-colors">
                <td className={cn(FIRST_CELL, "text-sm font-medium text-foreground break-words")}>{drug.drug_name}</td>
                <td className={cn(CELL, "text-sm text-foreground tabular-nums")}>{formatQuantity(drug.stock_count, drug.unit)}</td>
                <td className={cn(CELL, "text-sm text-muted-foreground tabular-nums")}>{formatQuantity(drug.reserved_count ?? 0, drug.unit)}</td>
                <td className={cn(CELL, "text-sm font-semibold text-foreground tabular-nums")}>{formatQuantity(availableCount(drug), drug.unit)}</td>
                <td className={CELL}><StockStatusBadge count={availableCount(drug)} totalStockLevel={drug.total_stock_level} /></td>
                <td className={cn(CELL, "text-sm text-muted-foreground")}>{formatDate(drug.last_updated_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {drugs.length === 0 && !isLoading && (
          <div className="text-center py-12">
            <DrugIcon className="mx-auto h-16 w-16 text-muted-foreground/50" />
            <h3 className="mt-4 text-lg font-medium text-foreground">No medications</h3>
            <p className="mt-2 text-muted-foreground">
              Add medications from the{" "}
              <Link href="/pharmacy/dashboard" className="text-primary underline">inventory management</Link>{" "}
              page.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
