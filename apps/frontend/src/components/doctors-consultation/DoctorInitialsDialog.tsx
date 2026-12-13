"use client";

import { FormEvent, useEffect, useId, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_DOCTOR_INITIALS, isValidDoctorInitials, normalizeDoctorInitials } from "@/stores/useDoctorInitialsStore";

interface Props {
  open: boolean;
  // The initials this laptop has now, to change them; "" when asking for the first time.
  current: string;
  onSave: (initials: string) => void;
  onCancel: () => void;
}

/** Asks the doctor at this laptop for their initials, saved with the Consult notes they write. */
export default function DoctorInitialsDialog({ open, current, onSave, onCancel }: Props) {
  const [value, setValue] = useState(current);
  const [tried, setTried] = useState(false);
  const inputId = useId();
  const hintId = useId();
  useEffect(() => { if (open) { setValue(current); setTried(false); } }, [open, current]);
  const valid = isValidDoctorInitials(value);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (valid) onSave(normalizeDoctorInitials(value));
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{current ? "Change your initials" : "Your initials"}</DialogTitle>
            <DialogDescription>
              Saved with the consultation notes you write today, so ushers and other stations can see which
              doctor saw each patient. Kept on this laptop for today only, not on the account.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor={inputId} className="text-sm font-medium">Initials</label>
            <Input id={inputId} autoFocus autoComplete="off" maxLength={MAX_DOCTOR_INITIALS + 4} placeholder="e.g. LHY"
              value={value} onChange={(event) => setValue(event.target.value)}
              aria-invalid={tried && !valid} aria-describedby={hintId} className="uppercase" />
            <p id={hintId} className={tried && !valid ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
              Letters only, up to {MAX_DOCTOR_INITIALS}. Shown as &ldquo;Dr {normalizeDoctorInitials(value) || "LHY"}&rdquo;.
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>Not now</Button>
            <Button type="submit">Save initials</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
