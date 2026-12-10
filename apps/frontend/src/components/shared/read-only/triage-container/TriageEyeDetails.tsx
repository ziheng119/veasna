"use client";

import { QueuedPatient } from "@/lib/types/patient";
import { useVisitChanges } from "@/hooks/useVisitChanges";
import { Fragment, useEffect, useState } from "react";
import { EYE_READING_FIELDS, EYE_READING_ROWS } from "../../EyeReadingsGrid";
import { getVisualAcuity } from "@/lib/api/visit/getSnellensTest";
import { VisualAcuity } from "@/lib/types/visualAcuity";
import { SNELLENS_TEST } from "@/constants/strings";
import { PARTNER_NGO_NAME } from "@/constants/partnerNgo";

interface Props {
  patient: QueuedPatient;
}

/**
 * What Triage's Visual Acuity tab recorded, in the "From Triage" list: "Suspected eye problems" and
 * the notes, lined up like the rows above them. Triage only asks about the eyes (Partner NGO takes
 * the readings); a visit from before that change also shows the readings Triage took, folded.
 * Nothing shows when the tab was left empty.
 */
export default function TriageEyeDetails({ patient }: Props) {
  const [visualAcuity, setVisualAcuity] = useState<VisualAcuity | null>(null);
  // Saves elsewhere (e.g. Triage on another device) reload this.
  const changes = useVisitChanges(patient.visit_id);

  useEffect(() => {
    let cancelled = false;
    getVisualAcuity(patient.patient_id, patient.visit_id)
      .then((data) => { if (!cancelled) setVisualAcuity(data); })
      .catch((err) => { console.error("Failed to fetch visual acuity:", err); });
    return () => { cancelled = true; };
  }, [patient.patient_id, patient.visit_id, changes]);

  const notes = visualAcuity?.notes?.trim();
  const suspected = visualAcuity?.suspected_eye_problems === true;
  const hasReadings = EYE_READING_FIELDS.some((field) => Boolean(visualAcuity?.[field]));
  if (!visualAcuity || (!suspected && !notes && !hasReadings)) return null;

  return (
    <div className="space-y-3">
      {(suspected || notes) && (
        // Same rhythm as the presenting complaint above: a 9rem label column, the value beside it.
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[9rem_1fr] sm:gap-y-1">
          {suspected && (
            <div className="contents">
              <dt className="text-muted-foreground">Eye problems</dt>
              <dd className="text-foreground">Suspected (eyes to be checked at {PARTNER_NGO_NAME})</dd>
            </div>
          )}
          {notes && (
            <div className="contents">
              <dt className="text-muted-foreground">Eye notes</dt>
              <dd className="whitespace-pre-wrap text-foreground">{notes}</dd>
            </div>
          )}
        </dl>
      )}
      {hasReadings && (
        // Low priority on this screen: collapsed by default, smaller text.
        <details className="w-full rounded-md border border-border px-3 py-2 text-sm text-muted-foreground">
          <summary className="cursor-pointer select-none font-medium">
            {SNELLENS_TEST} (taken at Triage)
            <span className="ml-2 font-normal">
              L {visualAcuity.left_without_pinhole || "N/A"} · R {visualAcuity.right_without_pinhole || "N/A"} (without pinhole)
            </span>
          </summary>
          <div className="mt-2 grid w-full grid-cols-3 items-center gap-x-4 gap-y-1.5 text-foreground">
            <p className="text-start font-semibold">Visual Acuity</p>
            <p className="text-center font-semibold">Left (OS)</p>
            <p className="text-center font-semibold">Right (OD)</p>
            {EYE_READING_ROWS.map((row) => (
              <Fragment key={row.key}>
                <p className="text-start">{row.label}</p>
                <p className="text-center">{visualAcuity[`left_${row.key}`] || "N/A"}</p>
                <p className="text-center">{visualAcuity[`right_${row.key}`] || "N/A"}</p>
              </Fragment>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
