import { PharmacyStats } from "@/lib/types/drug";
import { stockByUnitParts } from "@/constants/drugUnits";
import { cn } from "@/lib/utils";

const CARD = "rounded-lg border px-4 py-5 shadow-sm";

interface DashboardStatsProps {
    stats: PharmacyStats;
}

// A count card that is coloured only when there is something to act on, neutral at 0.
function LevelCard({ label, count, tone }: { label: string; count: number; tone: "red" | "amber" }) {
    const active = count > 0;
    const colours = tone === "red"
        ? { card: "border-destructive/20 bg-destructive/5", text: "text-destructive-ink" }
        : { card: "border-warning-line bg-warning-soft", text: "text-warning-ink" };
    return (
        <div className={cn(CARD, active ? colours.card : "border-border bg-card")}>
            <p className={cn("text-sm", active ? colours.text : "text-muted-foreground")}>{label}</p>
            <p className={cn("mt-1 text-3xl font-bold", active ? colours.text : "text-foreground")}>{count}</p>
        </div>
    );
}

export function DashboardStats({ stats }: DashboardStatsProps) {
    // Pills, bottles, tubes and so on can't be added up, so the total is given per unit.
    const byUnit = stats.stock_by_unit ? stockByUnitParts(stats.stock_by_unit) : [String(stats.total_stock)];
    return (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <div className={cn(CARD, "border-border bg-card")}>
                <p className="text-sm text-muted-foreground">Total medications</p>
                <p className="mt-1 text-3xl font-bold text-foreground">{stats.total_medications}</p>
            </div>
            <div className={cn(CARD, "border-border bg-card")}>
                <p className="text-sm text-muted-foreground">Total stock</p>
                {byUnit.length
                    ? <ul className="mt-1 space-y-0.5 text-sm font-semibold text-foreground tabular-nums" aria-label="Total stock by unit">
                        {byUnit.map((part) => <li key={part}>{part}</li>)}
                      </ul>
                    : <p className="mt-1 text-3xl font-bold text-foreground">0</p>}
                {!!stats.total_reserved && (
                    <p className="mt-1 text-xs text-muted-foreground">{stats.total_reserved} reserved for prescriptions</p>
                )}
            </div>
            <LevelCard label="Out of stock" count={stats.out_of_stock} tone="red" />
            <LevelCard label="Low stock" count={stats.low_stock} tone="red" />
            <LevelCard label="Medium stock" count={stats.medium_stock ?? 0} tone="amber" />
        </div>
    );
}
