"use client";

import { useEffect, useId, useState } from "react";
import { CalendarDays, ChevronLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  MONTH_NAMES, birthDateLimits, daysInMonth, isoToTyped, readTypedDate, tidyTypedDate, toIsoDate,
} from "@/lib/birthDate";

interface Props {
  id: string;
  // YYYY-MM-DD, or "" for none.
  value: string;
  // Called with YYYY-MM-DD once a whole, real date is typed or picked, and with "" otherwise.
  onChange: (iso: string) => void;
  // The problem with what is typed (unfinished or not a real date), or null; so a form can refuse
  // to save it. Shown under the field once the user leaves it, or at once for a date that can't be.
  onErrorChange?: (message: string | null) => void;
  // Show the problem now, e.g. after the form refused to save it.
  showError?: boolean;
  className?: string;
}

type Step = "decade" | "year" | "month" | "day";
const PICK = "flex min-h-11 items-center justify-center rounded-md border border-border px-2 text-sm tabular-nums transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-35";
const PICKED = "border-primary bg-primary text-primary-foreground hover:bg-primary/90";

/**
 * A date of birth typed as DD/MM/YYYY (slashes go in by themselves), with a calendar button for
 * those who'd rather pick: a decade, then the year, the month and the day. Never a calendar to page
 * through month by month.
 */
export default function DateOfBirthInput({ id, value, onChange, onErrorChange, showError, className }: Props) {
  const [text, setText] = useState(() => isoToTyped(value));
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState(false);
  const errorId = useId();
  const read = readTypedDate(text);
  const typedIso = read.state === "valid" ? read.iso : "";

  // A date set from outside (a returning patient chosen, the form emptied, a draft put back).
  useEffect(() => {
    if ((value || "") !== typedIso) {
      setText(isoToTyped(value));
      setLeft(false);
    }
    // Only when the value from outside changes: typing changes typedIso first.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const message = read.state === "incomplete" || read.state === "invalid" ? read.message : null;
  useEffect(() => { onErrorChange?.(message); }, [message, onErrorChange]);
  const shownMessage = read.state === "invalid" || ((left || showError) && read.state === "incomplete") ? message : null;

  const type = (raw: string) => {
    const tidied = tidyTypedDate(raw);
    setText(tidied);
    const next = readTypedDate(tidied);
    onChange(next.state === "valid" ? next.iso : "");
  };

  const picked = (iso: string) => {
    setText(isoToTyped(iso));
    setLeft(false);
    onChange(iso);
    setOpen(false);
  };

  return (
    <div className={className}>
      <div className="flex gap-2">
        <Input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD/MM/YYYY"
          maxLength={10}
          value={text}
          onChange={(event) => type(event.target.value)}
          onBlur={() => setLeft(true)}
          aria-invalid={!!shownMessage}
          aria-describedby={shownMessage ? errorId : undefined}
          className="tabular-nums"
        />
        <button type="button" onClick={() => setOpen(true)} aria-label="Pick the date of birth: decade, year, month, day"
          className="flex size-9 shrink-0 items-center justify-center rounded-md border border-input bg-background text-muted-foreground shadow-xs hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <CalendarDays className="size-4" aria-hidden="true" />
        </button>
      </div>
      {shownMessage && <p id={errorId} className="mt-1 text-xs text-destructive">{shownMessage}</p>}
      {open && <BirthDatePicker open={open} onOpenChange={setOpen} value={typedIso || value} onPick={picked} />}
    </div>
  );
}

/** Decade, then year, month and day: four taps to any date of birth. */
export function BirthDatePicker({ open, onOpenChange, value, onPick }: {
  open: boolean; onOpenChange: (open: boolean) => void; value: string; onPick: (iso: string) => void;
}) {
  const { earliest, latest } = birthDateLimits();
  const [step, setStep] = useState<Step>("decade");
  const [decade, setDecade] = useState(0);
  const [year, setYear] = useState(0);
  const [month, setMonth] = useState(0);
  const chosen = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  const [chosenYear, chosenMonth, chosenDay] = chosen ? [Number(chosen[1]), Number(chosen[2]), Number(chosen[3])] : [0, 0, 0];

  const firstYear = Number(earliest.slice(0, 4));
  const lastYear = Number(latest.slice(0, 4));
  const decades: number[] = [];
  for (let start = Math.floor(firstYear / 10) * 10; start <= lastYear; start += 10) decades.push(start);
  // Whether any date in [from, to] (YYYY-MM-DD) can be a date of birth.
  const allowed = (from: string, to: string) => to >= earliest && from <= latest;

  const back = () => setStep(step === "day" ? "month" : step === "month" ? "year" : "decade");
  const title = step === "decade" ? "Pick the decade"
    : step === "year" ? `${decade}–${decade + 9}: pick the year`
    : step === "month" ? `${year}: pick the month`
    : `${MONTH_NAMES[month - 1]} ${year}: pick the day`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Date of birth</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        {step !== "decade" && (
          <button type="button" onClick={back}
            className="-mt-2 flex w-fit items-center gap-1 rounded-md text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronLeft className="size-4" aria-hidden="true" /> Back
          </button>
        )}
        {step === "decade" && (
          <div className="grid grid-cols-3 gap-2">
            {decades.map((start) => (
              <button key={start} type="button" className={cn(PICK, chosenYear >= start && chosenYear <= start + 9 && PICKED)}
                onClick={() => { setDecade(start); setStep("year"); }}>
                {start}–{start + 9}
              </button>
            ))}
          </div>
        )}
        {step === "year" && (
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, i) => decade + i).map((y) => (
              <button key={y} type="button" className={cn(PICK, y === chosenYear && PICKED)}
                disabled={!allowed(`${y}-01-01`, `${y}-12-31`)}
                onClick={() => { setYear(y); setStep("month"); }}>
                {y}
              </button>
            ))}
          </div>
        )}
        {step === "month" && (
          <div className="grid grid-cols-4 gap-2">
            {MONTH_NAMES.map((name, i) => (
              <button key={name} type="button" className={cn(PICK, year === chosenYear && i + 1 === chosenMonth && PICKED)}
                disabled={!allowed(toIsoDate(year, i + 1, 1), toIsoDate(year, i + 1, daysInMonth(year, i + 1)))}
                onClick={() => { setMonth(i + 1); setStep("day"); }}>
                {name}
              </button>
            ))}
          </div>
        )}
        {step === "day" && (
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: daysInMonth(year, month) }, (_, i) => i + 1).map((day) => {
              const iso = toIsoDate(year, month, day);
              return (
                <button key={day} type="button" className={cn(PICK, "px-0", year === chosenYear && month === chosenMonth && day === chosenDay && PICKED)}
                  disabled={!allowed(iso, iso)} aria-label={`${day} ${MONTH_NAMES[month - 1]} ${year}`}
                  onClick={() => onPick(iso)}>
                  {day}
                </button>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
