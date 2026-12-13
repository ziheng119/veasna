"use client";

import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useFormOptions } from "@/stores/useFormOptionsStore";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  // The doctor this laptop has now, to change it; null when asking for the first time.
  current: string | null;
  onChoose: (doctor: string) => void;
  onCancel: () => void;
}

const CHOICE = "flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border px-4 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Asks the doctor at this laptop who they are, from the doctors listed for referral letters
 * (Station data). Their name is saved with the Consult notes they write today.
 */
export default function ConsultDoctorDialog({ open, current, onChoose, onCancel }: Props) {
  const doctors = useFormOptions("referral_doctors");
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{current ? "Change doctor" : "Who are you?"}</DialogTitle>
          <DialogDescription>
            Your name is saved with the consultation notes you write today, so ushers and other stations
            can see which doctor saw each patient. Kept on this laptop for today only, not on the account.
          </DialogDescription>
        </DialogHeader>
        {doctors.length ? (
          <div role="radiogroup" aria-label="Doctor" className="grid gap-2">
            {doctors.map((option) => {
              const chosen = option.label === current;
              return (
                <button key={option.id} type="button" role="radio" aria-checked={chosen} onClick={() => onChoose(option.label)}
                  className={cn(CHOICE, chosen ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-accent")}>
                  {option.label}
                  {chosen && <Check className="size-4" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No doctors are listed yet. An admin adds them under Referral doctors on the Station data page.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>Not now</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
