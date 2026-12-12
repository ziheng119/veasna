import React, { useState } from "react";
import type { AddDrugPayload } from "@/lib/api/pharmacy/pharmacy";
import { DrugUnit, unitWord } from "@/constants/drugUnits";
import { DrugUnitSelect } from "./DrugUnitSelect";

interface AddDrugSidebarProps {
  onSubmit: (newDrug: AddDrugPayload) => void;
}

const FIELD = "w-full px-3 py-2 border border-input text-black bg-white rounded-md focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent";

export function AddDrugSidebar({ onSubmit }: AddDrugSidebarProps) {
  const [drugName, setDrugName] = useState("");
  const [unit, setUnit] = useState<DrugUnit | null>(null);
  const [stockCount, setStockCount] = useState(0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // The browser checks both required fields first; this covers anything that skips that.
    if (!drugName.trim() || !unit) return;

    onSubmit({
      drug_name: drugName.trim(),
      stock_count: Math.max(0, stockCount),
      unit,
    });

    setDrugName("");
    setUnit(null);
    setStockCount(0);
  };

  return (
    <div className="bg-white border border-border rounded-lg p-6 shadow-sm xl:max-h-full xl:overflow-y-auto">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-foreground">Add New Drug</h3>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="drugName" className="block text-sm font-medium text-foreground mb-1">
            Drug Name *
          </label>
          <input
            type="text"
            id="drugName"
            value={drugName}
            onChange={(e) => setDrugName(e.target.value)}
            className={FIELD}
            placeholder="e.g., Paracetamol 500mg"
            required
          />
        </div>

        <div>
          <label htmlFor="drugUnit" className="block text-sm font-medium text-foreground mb-1">
            Unit *
          </label>
          <DrugUnitSelect id="drugUnit" value={unit} onChange={setUnit} required className="w-full" />
          <p className="mt-1 text-xs text-muted-foreground">What the stock is counted and prescribed in.</p>
        </div>

        <div>
          <label htmlFor="stockCount" className="block text-sm font-medium text-foreground mb-1">
            Initial Stock Count{unit ? ` (${unitWord(2, unit)})` : ""}
          </label>
          <input
            type="number"
            id="stockCount"
            min="0"
            value={stockCount}
            onChange={(e) => setStockCount(parseInt(e.target.value, 10) || 0)}
            className={`${FIELD} [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
            placeholder="0"
          />
          <p className="mt-1 text-xs text-muted-foreground">Also becomes the total stock level (100%), which you can change later.</p>
        </div>

        <div className="flex gap-3 pt-4">
          <button
            type="submit"
            className="flex-1 bg-primary hover:bg-primary/90 text-white py-2 px-4 rounded-md transition-colors font-medium shadow-sm"
          >
            Add Drug
          </button>
        </div>
      </form>
    </div>
  );
}
