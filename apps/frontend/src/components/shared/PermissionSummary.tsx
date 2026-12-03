import { Check, X } from "lucide-react";
import { PERMISSIONS, Permission } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const BUBBLE = "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs font-medium";

/**
 * What a non-admin account may and may not do, for the account menu: permitted actions in green
 * bubbles on the left, the rest in red on the right (same bubble shape as the Accounts page picker).
 */
export default function PermissionSummary({ allowed }: { allowed: readonly Permission[] }) {
  const permitted = PERMISSIONS.filter(permission => allowed.includes(permission.key));
  const denied = PERMISSIONS.filter(permission => !allowed.includes(permission.key));

  const column = (title: string, items: typeof permitted, on: boolean, empty: string) => (
    <div className="min-w-0 space-y-1.5">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      {items.length ? (
        <ul className="flex flex-col items-start gap-1.5">
          {items.map(permission => (
            <li key={permission.key} title={permission.description}
              className={cn(BUBBLE, on
                ? "border-success-line bg-success-tint text-success-ink"
                : "border-destructive/30 bg-destructive/10 text-destructive")}>
              {on ? <Check className="size-3.5 shrink-0" aria-hidden="true" /> : <X className="size-3.5 shrink-0" aria-hidden="true" />}
              {permission.label}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">{empty}</p>
      )}
    </div>
  );

  return (
    <div className="w-[22rem] space-y-2.5">
      <div className="grid grid-cols-2 gap-3">
        {column("Can", permitted, true, "Station queues only")}
        {column("Can't", denied, false, "Nothing")}
      </div>
      <p className="text-xs text-muted-foreground">Only admins can change these</p>
    </div>
  );
}
