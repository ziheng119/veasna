import { PharmacyStats } from "@/lib/types/drug";
import { cn } from "@/lib/utils";

const CARD = "rounded-lg border px-4 py-5 shadow-sm";

interface DashboardStatsProps {
    stats: PharmacyStats;
}

export function DashboardStats({ stats }: DashboardStatsProps) {
    return (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className={cn(CARD, "border-border bg-card")}>
                <p className="text-sm text-muted-foreground">Total medications</p>
                <p className="mt-1 text-3xl font-bold text-foreground">{stats.total_medications}</p>
            </div>
            <div className={cn(CARD, "border-border bg-card")}>
                <p className="text-sm text-muted-foreground">Total stock</p>
                <p className="mt-1 text-3xl font-bold text-foreground">{stats.total_stock}</p>
                {!!stats.total_reserved && (
                    <p className="mt-1 text-xs text-muted-foreground">{stats.total_reserved} reserved for prescriptions</p>
                )}
            </div>
            {/* Red and amber only when there is something to act on; neutral at 0. */}
            <div className={cn(CARD, stats.out_of_stock > 0 ? "border-destructive/20 bg-destructive/5" : "border-border bg-card")}>
                <p className={cn("text-sm", stats.out_of_stock > 0 ? "text-destructive" : "text-muted-foreground")}>Out of stock</p>
                <p className={cn("mt-1 text-3xl font-bold", stats.out_of_stock > 0 ? "text-destructive" : "text-foreground")}>{stats.out_of_stock}</p>
            </div>
            <div className={cn(CARD, stats.low_stock > 0 ? "border-warning-line bg-warning-soft" : "border-border bg-card")}>
                <p className={cn("text-sm", stats.low_stock > 0 ? "text-warning-ink" : "text-muted-foreground")}>Low stock</p>
                <p className={cn("mt-1 text-3xl font-bold", stats.low_stock > 0 ? "text-warning-ink" : "text-foreground")}>{stats.low_stock}</p>
            </div>
        </div>
    );
}
