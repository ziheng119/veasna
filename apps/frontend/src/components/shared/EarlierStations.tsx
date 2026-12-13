"use client";

import { ReactNode, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { QueuedPatient } from "@/lib/types/patient";
import { StationId, stationLabel } from "@/constants/stations";
import { formatQuantity } from "@/constants/drugUnits";
import { formatReferralDay, parseReferralDestinations } from "@/constants/referral";
import { getVisitSummary, VisitSummary } from "@/lib/api/visit/getVisitSummary";
import { useVisitChanges } from "@/hooks/useVisitChanges";
import { useRememberedOpen } from "@/hooks/useRememberedOpen";
import { useFormOptions } from "@/stores/useFormOptionsStore";
import { formatDoctors } from "@/stores/useDoctorInitialsStore";
import { StationMark } from "./StationBadge";

type Row = { label: string; value: ReactNode };
type Part = { station: StationId; rows: Row[] };

const text = (value: string | null | undefined) => value?.trim() || "";
const pair = (left: string | null, right: string | null) => (left || right ? `L ${left || "–"} · R ${right || "–"}` : "");
const rowsOf = (rows: (Row | false)[]) => rows.filter((row): row is Row => !!row && row.value !== "" && row.value !== null);

/**
 * What the other stations saved for this visit, as text to read (never fields to type in, so
 * nothing at an earlier station can be overwritten from here): Consult (with the doctors who saw the
 * patient and any hospital referral), Physiotherapy, Dental, Partner NGO and the prescriptions.
 * Triage shows on its own above (TriageFindings). Leaves out the station whose page this is, and
 * stations that saved nothing. Folds like the sections above; on Physiotherapy, Consult starts open.
 */
export default function EarlierStations({ patient, station }: { patient: QueuedPatient; station: StationId }) {
  const [summary, setSummary] = useState<VisitSummary | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const changes = useVisitChanges(patient.visit_id);
  const [open, setOpen] = useRememberedOpen("earlier-stations");
  const conditions = useFormOptions("consultation_conditions");
  const sevaReferrals = useFormOptions("seva_referrals");

  useEffect(() => {
    const controller = new AbortController();
    if (changes === 0) { setSummary(undefined); setFailed(false); }
    getVisitSummary(patient.visit_id, controller.signal)
      .then((data) => { setSummary(data); setFailed(false); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [patient.visit_id, changes]);

  const parts: Part[] = [];
  if (summary) {
    const { consultation, referral, physiotherapy, dental, seva, prescriptions } = summary;
    if (station !== "consultation" && (consultation || referral)) {
      const conditionLabels = consultation?.condition_categories?.map((id) => conditions.find((c) => c.id === id)?.label ?? id);
      const destinations = referral ? parseReferralDestinations(referral.referral_type).join(", ") : "";
      parts.push({ station: "consultation", rows: rowsOf([
        { label: "Seen by", value: formatDoctors(consultation?.doctor_initials) },
        { label: "Notes", value: text(consultation?.notes) },
        !!conditionLabels && { label: "Conditions", value: conditionLabels.length ? conditionLabels.join(", ") : "None of the listed" },
        !!referral && { label: "Hospital referral", value: [destinations, referral.referral_date && `on ${formatReferralDay(referral.referral_date)}`].filter(Boolean).join(" ") || "Written" },
        !!referral && { label: "Referral reason", value: [text(referral.illness), text(referral.reason)].filter(Boolean).join(": ") },
      ]) });
    }
    if (station !== "physiotherapy" && physiotherapy) {
      parts.push({ station: "physiotherapy", rows: rowsOf([
        { label: "Notes", value: text(physiotherapy.notes) },
        physiotherapy.painpoints > 0 && { label: "Body chart", value: `${physiotherapy.painpoints} point${physiotherapy.painpoints === 1 ? "" : "s"} marked` },
      ]) });
    }
    if (station !== "dental" && dental) {
      parts.push({ station: "dental", rows: rowsOf([
        { label: "Notes", value: text(dental.notes) },
        dental.referral_needed && { label: "Referral", value: "Referral needed" },
      ]) });
    }
    if (station !== "seva" && seva) {
      const referralLabel = seva.referral ? sevaReferrals.find((option) => option.id === seva.referral)?.label ?? seva.referral : "";
      parts.push({ station: "seva", rows: rowsOf([
        { label: "Without pinhole", value: pair(seva.left_without_pinhole, seva.right_without_pinhole) },
        { label: "With pinhole", value: pair(seva.left_with_pinhole, seva.right_with_pinhole) },
        { label: "With own glasses", value: pair(seva.left_with_glasses, seva.right_with_glasses) },
        { label: "Diagnosis", value: text(seva.diagnosis) },
        seva.refer_optician && { label: "Optician", value: "Sent to optician" },
        { label: "Referral", value: [referralLabel, seva.date_of_referral && `on ${formatReferralDay(seva.date_of_referral)}`].filter(Boolean).join(" ") },
        { label: "Notes", value: text(seva.notes) },
      ]) });
    }
    // Consult has its own prescribing panel.
    if (station !== "consultation" && station !== "pharmacy" && prescriptions.length) {
      parts.push({ station: "pharmacy", rows: prescriptions.map((p, index) => ({
        label: index === 0 ? "Prescribed" : "",
        value: `${p.drug_name}, ${formatQuantity(p.quantity, p.unit)}${p.instructions.trim() ? `: ${p.instructions.trim()}` : ""} (${p.status === "dispensed" ? "given" : "not given yet"})`,
      })) });
    }
  }
  const shown = parts.filter((part) => part.rows.length);
  const names = shown.map((part) => stationLabel(part.station)).join(", ");

  return (
    <details open={open} onToggle={(event) => { if (event.currentTarget.open !== open) setOpen(event.currentTarget.open); }} className="group/earlier">
      <summary className="flex cursor-pointer select-none list-none items-center gap-2.5 rounded-md text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        Other stations this visit
        <span className="min-w-0 truncate font-normal text-muted-foreground">
          {failed ? "" : summary === undefined ? "Loading…" : shown.length ? names : "Nothing saved yet"}
        </span>
        <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open/earlier:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="mt-3 space-y-3">
        {failed ? (
          <p className="text-sm text-muted-foreground">Couldn&apos;t load what the other stations saved. It shows again once the host can be reached.</p>
        ) : summary === undefined ? (
          <p className="text-sm text-muted-foreground" aria-live="polite">Loading what the other stations saved…</p>
        ) : !shown.length ? (
          <p className="text-sm text-muted-foreground">No other station has saved anything for this visit yet.</p>
        ) : shown.map((part) => (
          <StationPart key={part.station} part={part} startOpen={station === "physiotherapy" && part.station === "consultation"} />
        ))}
      </div>
    </details>
  );
}

// One station's record, folded to its name unless it starts open; read-only text.
function StationPart({ part, startOpen }: { part: Part; startOpen: boolean }) {
  return (
    <details open={startOpen || undefined} className="group/part rounded-lg border border-border bg-background/60 px-3 py-2">
      <summary className="flex cursor-pointer select-none list-none items-center gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        <StationMark station={part.station} className="size-5" />
        {stationLabel(part.station)}
        <ChevronDown className="ml-auto size-4 text-muted-foreground transition-transform duration-200 group-open/part:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      {/* Same rhythm as From Registration and From Triage: a 9rem label column, the value beside it. */}
      <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[9rem_1fr] sm:gap-y-1">
        {part.rows.map((row, index) => (
          <div key={index} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="whitespace-pre-wrap text-foreground">{row.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
