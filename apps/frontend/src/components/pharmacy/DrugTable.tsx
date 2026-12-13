import { DrugIcon } from "@/assets/icons"
import { Drug } from "@/lib/types/drug"
import { DrugTableRow } from "./DrugTableRow"
import { useMemo } from "react"
import { PageCard } from "../shared/PageCard"
import { DrugUnit, stockByUnitParts, stockLevel } from "@/constants/drugUnits"

interface DrugTableProps {
    drugs: Drug[]
    onStockCountChange: (drugId: number, newCount: number) => void
    onDrugNameChange: (drugId: number, newName: string) => void
    onUnitChange: (drugId: number, unit: DrugUnit) => void
    onStockLevelChange: (drugId: number, level: number) => void
    onDeleteDrug: (drugId: number) => void
}

const HEAD = "px-6 py-4 text-left text-xs font-bold text-muted-foreground uppercase tracking-wider";

export function DrugTable({ drugs, onStockCountChange, onDrugNameChange, onUnitChange, onStockLevelChange, onDeleteDrug }: DrugTableProps) {

    // The same bands as the badges, on available stock (stock not reserved by prescriptions).
    const stats = useMemo(() => {
        const levels = drugs.map(d => stockLevel(d.available_count ?? d.stock_count, d.total_stock_level));
        const count = (level: string) => levels.filter(l => l === level).length;
        const stockByUnit = stockByUnitParts(drugs.map(d => ({ unit: d.unit ?? null, total: d.stock_count })));
        return { outOfStock: count("out"), lowStock: count("low"), mediumStock: count("medium"), stockByUnit };
    }, [drugs]);

    return (
        <PageCard
          title="Drug Inventory"
          className="overflow-hidden"
          contentClassName="px-0"
          headerExtra={
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <div className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <p className="text-xs text-muted-foreground">Total Items</p>
                <p className="font-semibold text-foreground">{drugs.length}</p>
              </div>
              <div className="rounded-lg border border-border bg-background px-3 py-2 text-sm">
                <p className="text-xs text-muted-foreground">Total Stock</p>
                {stats.stockByUnit.length
                  ? <ul className="font-semibold text-foreground tabular-nums" aria-label="Total stock by unit">
                      {stats.stockByUnit.map(part => <li key={part}>{part}</li>)}
                    </ul>
                  : <p className="font-semibold text-foreground">0</p>}
              </div>
              <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm">
                <p className="text-xs text-destructive-ink">Out of Stock</p>
                <p className="font-semibold text-destructive-ink">{stats.outOfStock}</p>
              </div>
              <div className="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm">
                <p className="text-xs text-destructive-ink">Low Stock</p>
                <p className="font-semibold text-destructive-ink">{stats.lowStock}</p>
              </div>
              <div className="rounded-lg border border-warning-line bg-warning-soft px-3 py-2 text-sm">
                <p className="text-xs text-warning-ink">Medium Stock</p>
                <p className="font-semibold text-warning-ink">{stats.mediumStock}</p>
              </div>
            </div>
          }
        >
          <div className="overflow-x-auto">
            {/* Wide enough for every column; narrower screens scroll sideways instead of squeezing names. */}
            <table className="w-full min-w-[960px] table-fixed">
              <thead className="bg-muted">
                <tr>
                  <th className={`w-[28%] ${HEAD}`}>Drug Name</th>
                  <th className={`w-40 ${HEAD}`}>Unit</th>
                  <th className={`w-[22%] ${HEAD}`}>Stock</th>
                  <th className={`w-48 ${HEAD}`}>Edit Count</th>
                  <th className={`w-40 ${HEAD}`} title="The 100% mark: Low up to 25% of it, Medium up to 50%">Total Stock Level</th>
                  <th className={`w-[100px] ${HEAD}`}>Actions</th>
                </tr>
              </thead>
              <tbody className="bg-card divide-y divide-border">
                {drugs.map((drug) => (
                  <DrugTableRow
                    key={drug.id}
                    drug={drug}
                    onStockCountChange={onStockCountChange}
                    onDrugNameChange={onDrugNameChange}
                    onUnitChange={onUnitChange}
                    onStockLevelChange={onStockLevelChange}
                    onDeleteDrug={onDeleteDrug}
                  />
                ))}
              </tbody>
            </table>

            {drugs.length === 0 && (
              <div className="text-center py-12">
                <DrugIcon className="mx-auto h-16 w-16 text-muted-foreground/50" />
                <h3 className="mt-4 text-lg font-medium text-foreground">No drugs found</h3>
                <p className="mt-2 text-muted-foreground">
                  Try adjusting your search criteria or check your spelling.
                </p>
              </div>
            )}
          </div>
        </PageCard>
    )
}
