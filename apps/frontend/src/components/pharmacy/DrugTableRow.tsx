import { useUserStore } from "@/stores/useUserStore";
import { can, isAdmin as isAdminRole } from "@/lib/permissions";
import { Drug } from "@/lib/types/drug"
import { StockStatusBadge } from "./StockStatusBadge"
import { StockCountInput } from "./StockCountInput"
import { DrugUnitSelect } from "./DrugUnitSelect"
import { TrashIcon, EditIcon } from "@/assets/icons"
import { Fragment, useEffect, useState } from "react"
import { Check, X } from "lucide-react"
import { DrugUnit, formatQuantity, stockPercent, unitWord } from "@/constants/drugUnits"

interface DrugTableRowProps {
    drug: Drug
    onStockCountChange: (drugId: number, newCount: number) => void
    onDrugNameChange: (drugId: number, newName: string) => void
    onUnitChange: (drugId: number, unit: DrugUnit) => void
    onStockLevelChange: (drugId: number, level: number) => void
    onDeleteDrug: (drugId: number) => void
}

const available = (drug: Drug) => drug.available_count ?? drug.stock_count ?? 0;

// The total stock level, saved when the field loses focus or Enter is pressed. Only a whole
// number above 0 is saved; anything else puts the saved value back.
function StockLevelInput({ drug, onSave }: { drug: Drug; onSave: (level: number) => void }) {
    const saved = drug.total_stock_level ?? null;
    const [value, setValue] = useState(saved === null ? "" : String(saved));
    useEffect(() => setValue(saved === null ? "" : String(saved)), [saved]);

    const save = () => {
        const level = Number(value);
        if (value.trim() && Number.isInteger(level) && level > 0) {
            if (level !== saved) onSave(level);
        } else {
            setValue(saved === null ? "" : String(saved));
        }
    };

    return (
        <input
            type="number"
            min={1}
            step={1}
            value={value}
            placeholder="Not set"
            aria-label={`Total stock level of ${drug.drug_name}`}
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            className="w-24 px-2 py-1 text-center text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
        />
    );
}

export function DrugTableRow({ drug, onStockCountChange, onDrugNameChange, onUnitChange, onStockLevelChange, onDeleteDrug }: DrugTableRowProps) {
    // Renaming, units, levels and stock counts: the "Pharmacy stock" permission. Deleting a drug: the admin only.
    const canManage = useUserStore(state => can(state.user, "pharmacy"));
    const isAdmin = useUserStore(state => isAdminRole(state.user?.role));
    const [isEditingName, setIsEditingName] = useState(false);
    const [editedName, setEditedName] = useState(drug.drug_name);

    const handleSaveName = () => {
        const trimmed = editedName.trim();
        if (trimmed && trimmed !== drug.drug_name) {
            onDrugNameChange(drug.id, trimmed);
        } else {
            setEditedName(drug.drug_name);
        }
        setIsEditingName(false);
    };

    const handleCancelEdit = () => {
        setEditedName(drug.drug_name);
        setIsEditingName(false);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter") handleSaveName();
        if (e.key === "Escape") handleCancelEdit();
    };

    const stock = drug.stock_count ?? 0;
    const level = drug.total_stock_level ?? null;
    const reserved = drug.reserved_count ?? 0;
    const percent = stockPercent(available(drug), level);

    return (
        <tr className="group hover:bg-accent/50 transition-colors duration-150">
          <td className="px-6 py-4">
            {isEditingName ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editedName}
                  onChange={(e) => setEditedName(e.target.value)}
                  onKeyDown={handleKeyDown}
                  autoFocus
                  className="px-2 py-1 text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                />
                <button onClick={handleSaveName} className="p-1 text-success hover:bg-success-soft rounded">
                  <Check className="h-4 w-4" />
                </button>
                <button onClick={handleCancelEdit} className="p-1 text-muted-foreground hover:bg-muted rounded">
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {/* Long names (e.g. "Dextromethorphan/triprolidine") break rather than run under the unit. */}
                <span className="min-w-0 text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                  {/* A combination ("Amoxicillin/clavulanic acid") may break after each slash. */}
                  {drug.drug_name.split("/").map((part, i) => <Fragment key={i}>{i > 0 && <>/<wbr /></>}{part}</Fragment>)}
                </span>
                {canManage && <button
                  onClick={() => setIsEditingName(true)} aria-label={`Rename ${drug.drug_name}`}
                  className="p-1 text-muted-foreground hover:text-foreground hover:bg-accent rounded opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <EditIcon className="h-3 w-3" />
                </button>}
              </div>
            )}
          </td>
          <td className="px-6 py-4">
            {canManage
              ? <DrugUnitSelect value={drug.unit} onChange={(unit) => onUnitChange(drug.id, unit)}
                  placeholder="Not set" aria-label={`Unit of ${drug.drug_name}`} className="w-28 py-1" />
              : <span className="text-sm text-foreground">{drug.unit ? unitWord(2, drug.unit) : "Not set"}</span>}
          </td>
          <td className="px-6 py-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm font-semibold tabular-nums text-foreground">
                {level !== null ? `${stock} of ${formatQuantity(level, drug.unit)}` : formatQuantity(stock, drug.unit)}
              </span>
              <StockStatusBadge count={available(drug)} totalStockLevel={level} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {percent !== null
                ? reserved > 0 ? `${percent}% available (${reserved} reserved)` : `${percent}%`
                : reserved > 0 ? `${reserved} reserved · no total stock level yet` : "No total stock level yet"}
            </p>
          </td>
          <td className="px-6 py-4">
            {canManage
              ? <StockCountInput
                  drugName={drug.drug_name}
                  count={drug.stock_count}
                  onCountChange={(newCount) => onStockCountChange(drug.id, newCount)}
                />
              : <span className="text-xs text-muted-foreground">Needs &quot;Pharmacy stock&quot;</span>}
          </td>
          <td className="px-6 py-4">
            {canManage
              ? <StockLevelInput drug={drug} onSave={(newLevel) => onStockLevelChange(drug.id, newLevel)} />
              : <span className="text-sm tabular-nums text-foreground">{level ?? "Not set"}</span>}
          </td>
          <td className="px-6 py-4">
            {isAdmin && <button
              onClick={() => onDeleteDrug(drug.id)}
              className="p-2 text-destructive hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-destructive focus:ring-offset-1"
              title={`Delete ${drug.drug_name}`}
            >
              <TrashIcon className="h-4 w-4" />
            </button>}
          </td>
        </tr>
    )
}
