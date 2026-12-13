import { create } from "zustand";
import { hostNow } from "@/stores/useHostClockStore";
import type { StationId } from "@/constants/stations";

type ConnectionStatus = "connecting" | "live" | "offline";

// Visits saved elsewhere since the last notice: their ids, or null when any visit may have changed
// (a save that names no visit, or a reconnect after missed notices).
export type VisitChanges = { seq: number; visitIds: number[] | null };

// A patient open on a station page on some device (the host keeps the list in memory; see
// apps/backend/realtime.js): the doctor's initials at Consult, else null.
export type OpenPatient = { visitId: number; station: StationId; initials: string | null };

export const useRealtimeStore = create<{
  revision: number;
  status: ConnectionStatus;
  // When live updates were lost (host clock, ms), while they stay lost; null when live or never lost.
  offlineSince: number | null;
  visitChanges: VisitChanges;
  // Bumped only by the top bar's Refresh button, for pages that reload on request, not on every save.
  refreshRequests: number;
  // Patients open on a station page on any device (empty while live updates are lost).
  openPatients: OpenPatient[];
  // The patient this device has open on a station page, sent to the host (RealtimeConnection).
  myOpenPatient: OpenPatient | null;
  setOpenPatients: (openPatients: OpenPatient[]) => void;
  setMyOpenPatient: (patient: OpenPatient | null) => void;
  invalidate: () => void;
  requestRefresh: () => void;
  noteVisitChanges: (visitIds: number[] | null) => void;
  setStatus: (status: ConnectionStatus) => void;
}>((set) => ({
  revision: 0,
  status: "connecting",
  offlineSince: null,
  visitChanges: { seq: 0, visitIds: [] },
  refreshRequests: 0,
  openPatients: [],
  myOpenPatient: null,
  setOpenPatients: (openPatients) => set({ openPatients }),
  setMyOpenPatient: (myOpenPatient) => set({ myOpenPatient }),
  invalidate: () => set(state => ({ revision: state.revision + 1 })),
  requestRefresh: () => set(state => ({ revision: state.revision + 1, refreshRequests: state.refreshRequests + 1 })),
  noteVisitChanges: (visitIds) => set(state => ({ visitChanges: { seq: state.visitChanges.seq + 1, visitIds } })),
  setStatus: (status) => set(state => ({
    status,
    offlineSince: status === "live" ? null : state.offlineSince ?? (status === "offline" ? hostNow().getTime() : null),
  })),
}));
