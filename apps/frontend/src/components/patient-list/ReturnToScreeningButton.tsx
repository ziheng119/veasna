"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { CircleCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import DisabledActionHint from "@/components/shared/DisabledActionHint";
import { STATION_ICONS, STATION_INK } from "@/components/shared/StationBadge";
import { StationId, stationLabel, stationPageHref } from "@/constants/stations";
import { reopenVisit } from "@/lib/api/queue/reopenVisit";
import { canEditSavedData } from "@/lib/permissions";
import { PatientInfo } from "@/lib/types/patient";
import { cn } from "@/lib/utils";
import { useUserStore } from "@/stores/useUserStore";

interface Props {
  patient: PatientInfo;
  // Called after the patient is back in screening, to reload the list.
  onChanged?: () => void | Promise<unknown>;
  // Optional: the pop-up's open state, held by the caller so the whole Patient List row can open it.
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

// Whether this patient's visit today can be brought back into screening by an account that may move
// patients (canMove: "Edit today's queue").
export function canBringBack(patient: PatientInfo, canMove: boolean): boolean {
  return canMove && !!patient.finished_visit_id && !!patient.finished_stations?.length;
}

/**
 * "Finished" in the Patient List's Current column, for a patient whose visit today is finished or
 * discharged. Pressing it (or anywhere on their row) brings them back into screening (e.g. discharged by mistake): a pop-up asks
 * which station, from the ones on their route, with the one where they left picked (where they were
 * waiting when discharged, or the last one they finished). Their saved
 * forms are kept; family members are not moved. Needs "Edit today's queue".
 */
export default function ReturnToScreeningButton({ patient, onChanged, open: openProp, onOpenChange }: Props) {
  const router = useRouter();
  const token = useUserStore((state) => state.user?.token);
  const canMove = useUserStore((state) => canEditSavedData(state.user));
  const route = patient.finished_stations ?? [];
  const leftAt = patient.finished_station ?? route[route.length - 1] ?? null;
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  const [station, setStation] = useState<StationId | null>(leftAt);
  const [busy, setBusy] = useState(false);
  const name = patient.english_name || patient.khmer_name || "this patient";
  const visitId = patient.finished_visit_id;
  const disabled = !canBringBack(patient, canMove);

  // Each time the pop-up opens, the station where they left is picked again.
  useEffect(() => {
    if (open) setStation(leftAt);
  }, [open, leftAt]);

  const bringBack = async () => {
    if (!token || !visitId || !station) return;
    setBusy(true);
    try {
      const result = await reopenVisit(visitId, station, token);
      toast.success(`${name} is back in screening at ${stationLabel(result.current_station)}.`, { duration: 5000 });
      setOpen(false);
      await onChanged?.();
      router.push(stationPageHref(result.current_station, visitId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not bring the patient back into screening");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DisabledActionHint
        disabled={disabled}
        message={canMove ? "This visit can't be brought back here." : "Bringing a patient back into screening needs the \"Edit today's queue\" permission."}
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          title={disabled ? undefined : "Bring back into screening"}
          aria-label={`${name} finished today. Bring back into screening`}
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
            !disabled && "hover:bg-primary/10 hover:text-primary",
          )}
        >
          <CircleCheck className="size-3.5" aria-hidden="true" />
          Finished
        </button>
      </DisabledActionHint>

      <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
        <DialogContent className="sm:max-w-md" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Bring {name} back into screening?</DialogTitle>
            <DialogDescription>
              Their visit today is finished. Pick the station they go back to. Forms already saved are kept,
              and their family stays where it is.
            </DialogDescription>
          </DialogHeader>
          <div role="radiogroup" aria-label="Station to go back to" className="grid gap-1.5">
            {route.map((id) => {
              const Icon = STATION_ICONS[id];
              const picked = station === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  onClick={() => setStation(id)}
                  className={cn(
                    "flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    picked ? "border-primary bg-primary/10 font-medium" : "border-border hover:bg-accent",
                  )}
                >
                  <Icon className={cn("size-4 shrink-0", STATION_INK[id])} aria-hidden="true" />
                  <span className="flex-1">{stationLabel(id)}</span>
                  {id === leftAt && <span className="text-xs text-muted-foreground">Where they left</span>}
                </button>
              );
            })}
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={busy || !station} onClick={bringBack}>
              {busy ? "Working..." : station ? `Bring back to ${stationLabel(station)}` : "Bring back"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
