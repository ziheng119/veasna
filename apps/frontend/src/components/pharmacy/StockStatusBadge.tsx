import { Badge } from "../ui/badge";
import { StockLevel, stockLevel } from "@/constants/drugUnits";

interface StockStatusBadgeProps {
    // Available stock (on the shelf minus what pending prescriptions reserve).
    count: number;
    // The drug's 100% mark; without one the badge uses the old rule (20 or fewer is low).
    totalStockLevel?: number | null;
}

// Out of stock and Low are red, Medium amber, In stock green.
const LEVELS: Record<StockLevel, { label: string; variant: "destructive" | "warning" | "success" }> = {
    out: { label: "Out of Stock", variant: "destructive" },
    low: { label: "Low Stock", variant: "destructive" },
    medium: { label: "Medium Stock", variant: "warning" },
    ok: { label: "In Stock", variant: "success" },
};

export function StockStatusBadge({ count, totalStockLevel }: StockStatusBadgeProps) {
    const { label, variant } = LEVELS[stockLevel(count, totalStockLevel)];
    return (
        <Badge variant={variant} className="inline-flex min-w-24 justify-center">
            {label}
        </Badge>
    );
}
