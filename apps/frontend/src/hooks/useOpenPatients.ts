"use client";
import { useEffect } from "react";
import { StationId } from "@/constants/stations";
import { useRealtimeStore } from "@/stores/useRealtimeStore";
import { useTodaysDoctorInitials } from "@/stores/useDoctorInitialsStore";

/**
 * Tells every device that this page has a patient open at `station` (or none), so their queue
 * cards show them as being seen. At Consult the doctor's initials go with it. Cleared when the page
 * closes; the host also forgets it when this device's connection drops.
 */
export function useReportOpenPatient(station: StationId, visitId: number | null | undefined) {
  const doctor = useTodaysDoctorInitials();
  const initials = station === "consultation" ? doctor : null;
  useEffect(() => {
    useRealtimeStore.getState().setMyOpenPatient(visitId ? { visitId, station, initials } : null);
    return () => useRealtimeStore.getState().setMyOpenPatient(null);
  }, [station, visitId, initials]);
}
