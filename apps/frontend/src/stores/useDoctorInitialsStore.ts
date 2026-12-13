import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { hostToday } from "@/stores/useHostClockStore";

// The initials of the doctor using this laptop at Consult, sent with the notes they save
// (consultation.doctor_initials). A screening day's account is shared by every doctor, so they are
// kept on the laptop (localStorage), not the account, and are not forgotten on sign-out. They count
// for the clinic day they were given on: the next day the laptop asks again, as another doctor may
// be using it.
interface DoctorInitialsState {
  initials: string | null;
  // Host calendar day (YYYY-MM-DD) the initials were given on.
  day: string | null;
  set: (initials: string) => void;
}

export const useDoctorInitialsStore = create<DoctorInitialsState>()(
  persist(
    (set) => ({
      initials: null,
      day: null,
      set: (initials) => set({ initials, day: hostToday() }),
    }),
    { name: "veasna-doctor-initials", storage: createJSONStorage(() => localStorage) },
  ),
);

export const MAX_DOCTOR_INITIALS = 10;

// Trimmed and upper-cased, as the host keeps them; "" when nothing usable was typed. Must match
// apps/backend/utils/doctorInitials.js.
export function normalizeDoctorInitials(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleUpperCase();
}

export function isValidDoctorInitials(value: string): boolean {
  const initials = normalizeDoctorInitials(value);
  return initials.length > 0 && initials.length <= MAX_DOCTOR_INITIALS && /^\p{L}[\p{L}\p{M} .'-]*$/u.test(initials);
}

/** This laptop's doctor for today, or null when none has been given today. */
export function useTodaysDoctorInitials(): string | null {
  const { initials, day } = useDoctorInitialsStore();
  return initials && day === hostToday() ? initials : null;
}

/** "Dr LHY, Dr AB"; "" for none. */
export function formatDoctors(initials: readonly string[] | null | undefined): string {
  return (initials ?? []).map((value) => `Dr ${value}`).join(", ");
}
