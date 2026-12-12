import { DRUG_UNITS, DrugUnit, isDrugUnit } from "@/constants/drugUnits";
import { cn } from "@/lib/utils";

interface DrugUnitSelectProps {
    id?: string;
    value: DrugUnit | null | undefined;
    onChange: (unit: DrugUnit) => void;
    // Shown as the empty choice while no unit is chosen (the select is then required to change).
    placeholder?: string;
    required?: boolean;
    disabled?: boolean;
    className?: string;
    "aria-label"?: string;
}

/** What a drug's stock is counted in: pills, bottles, tubes, inhalers or sachets. */
export function DrugUnitSelect({ id, value, onChange, placeholder = "Choose a unit", required, disabled, className, ...rest }: DrugUnitSelectProps) {
    return (
        <select
            id={id}
            value={value ?? ""}
            required={required}
            disabled={disabled}
            aria-label={rest["aria-label"]}
            onChange={(e) => { if (isDrugUnit(e.target.value)) onChange(e.target.value); }}
            className={cn("rounded-md border border-input bg-white px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50", className)}
        >
            {!value && <option value="" disabled>{placeholder}</option>}
            {DRUG_UNITS.map((unit) => (
                <option key={unit.id} value={unit.id}>{unit.many[0].toUpperCase() + unit.many.slice(1)}</option>
            ))}
        </select>
    );
}
