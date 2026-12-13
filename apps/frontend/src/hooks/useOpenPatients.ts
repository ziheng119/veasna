"use client";
import { useEffect } from "react";
import { StationId } from "@/constants/stations";
import { useRealtimeStore } from "@/stores/useRealtimeStore";
import { useTodaysConsultDoctor } from "@/stores/useConsultDoctorStore";

/**
 * Tells every device that this page has a patient open at `station` (or none), so their queue
 * cards show them as being seen. At Consult the doctor's name goes with it. Cleared when the page
 * closes; the host also forgets it when this device's connection drops.
 */
export function useReportOpenPatient(station: StationId, visitId: number | null | undefined) {
  const consultDoctor = useTodaysConsultDoctor();
  const doctor = station === "consultation" ? consultDoctor : null;
  useEffect(() => {
    useRealtimeStore.getState().setMyOpenPatient(visitId ? { visitId, station, doctor } : null);
    return () => useRealtimeStore.getState().setMyOpenPatient(null);
  }, [station, visitId, doctor]);
}
