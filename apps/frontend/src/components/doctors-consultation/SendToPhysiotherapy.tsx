"use client";

import { useEffect, useId, useState } from "react";
import toast from "react-hot-toast";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { TB_ROUTE_LOCKED_HINT, isTbFlagged } from "@/constants/tb";
import { setStationNeeded } from "@/lib/api/queue/stations";
import { QueuedPatient } from "@/lib/types/patient";
import { useUserStore } from "@/stores/useUserStore";

/**
 * Physiotherapy has limited places, so only the doctor sends patients there: it is not offered at
 * registration or in Send to (constants/stations.ts DOCTOR_ADDED_STATION_IDS). Ticking adds it to
 * the patient's route in clinic order straight away, so they join the Physiotherapy queue after
 * Consult; unticking takes it off again.
 */
interface Props {
  patient: QueuedPatient;
  // Whether the patient goes (or went) to Physiotherapy, for the form's visit summary.
  onReferredChange?: (referred: boolean) => void;
}

export default function SendToPhysiotherapy({ patient, onReferredChange }: Props) {
  const token = useUserStore((state) => state.user?.token);
  const id = useId();
  const stations = patient.stations ?? [];
  const done = stations.some((s) => s.station === "physiotherapy" && s.completed);
  const [queued, setQueued] = useState(stations.some((s) => s.station === "physiotherapy" && !s.completed));
  const [saving, setSaving] = useState(false);
  // A TB patient only goes to Consult (and Pharmacy).
  const tbPatient = isTbFlagged(patient.tb_status);
  useEffect(() => onReferredChange?.(done || queued), [done, queued, onReferredChange]);

  const toggle = async (needed: boolean) => {
    if (!token) return;
    setSaving(true);
    try {
      await setStationNeeded(patient.visit_id, "physiotherapy", needed, token);
      setQueued(needed);
      toast.success(needed ? "Referred to Physiotherapy. The patient joins its queue after Consult." : "Physiotherapy referral removed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update stations");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-start gap-2 rounded-xl border border-border p-4">
      <Checkbox
        id={id}
        checked={done || queued}
        disabled={done || tbPatient || saving}
        onCheckedChange={(checked) => toggle(checked === true)}
        className="mt-0.5"
      />
      <div>
        <Label htmlFor={id} className="font-semibold">Refer to physiotherapy station</Label>
        <p className="mt-1 text-xs text-muted-foreground">
          {done ? "Already seen at Physiotherapy."
            : tbPatient ? TB_ROUTE_LOCKED_HINT
            : saving ? "Updating the patient's stations…"
            : queued ? "The patient joins the Physiotherapy queue after Consult."
            : "Only patients referred here join the Physiotherapy queue."}
        </p>
      </div>
    </div>
  );
}
