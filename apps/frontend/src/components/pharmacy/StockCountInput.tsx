import { useState, useEffect } from "react";
import { Minus, Plus } from "lucide-react";

interface StockCountInputProps {
    count: number;
    onCountChange: (newCount: number) => void;
    // The medicine, for screen readers: "Stock count of Paracetamol 500mg".
    drugName: string;
}

function toStockCount(value: number | null | undefined): number {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function StockCountInput({ count, onCountChange, drugName }: StockCountInputProps) {
    const safeCount = toStockCount(count);
    const [localValue, setLocalValue] = useState(safeCount.toString());

    useEffect(() => {
        setLocalValue(safeCount.toString());
    }, [safeCount]);

    const handleBlur = () => {
        const parsed = parseInt(localValue, 10);
        if (isNaN(parsed) || parsed < 0) {
            setLocalValue(safeCount.toString());
            return;
        }
        if (parsed !== safeCount) {
            onCountChange(parsed);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === "Enter") {
            (e.target as HTMLInputElement).blur();
        }
    };

    const handleIncrement = () => {
        const newCount = safeCount + 1;
        setLocalValue(newCount.toString());
        onCountChange(newCount);
    };

    const handleDecrement = () => {
        if (safeCount <= 0) return;
        const newCount = safeCount - 1;
        setLocalValue(newCount.toString());
        onCountChange(newCount);
    };

    return (
        <div className="flex items-center gap-1">
            <button
                type="button"
                onClick={handleDecrement}
                disabled={safeCount <= 0}
                aria-label={`One less ${drugName}`}
                title="One less"
                className="p-1.5 rounded-md border border-border hover:bg-accent disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
                <Minus aria-hidden="true" className="h-3 w-3" />
            </button>
            <input
                type="number"
                min="0"
                aria-label={`Stock count of ${drugName}`}
                value={localValue}
                onChange={(e) => setLocalValue(e.target.value)}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                className="w-20 px-2 py-1 text-center text-sm border border-border rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
                type="button"
                onClick={handleIncrement}
                aria-label={`One more ${drugName}`}
                title="One more"
                className="p-1.5 rounded-md border border-border hover:bg-accent transition-colors"
            >
                <Plus aria-hidden="true" className="h-3 w-3" />
            </button>
        </div>
    );
}
