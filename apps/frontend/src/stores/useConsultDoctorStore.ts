import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { hostToday } from "@/stores/useHostClockStore";

// The doctor using this laptop at Consult, picked from the referral doctors list (Station data),
// and sent with the notes they save (consultation.doctor_names). A screening day's account is shared
// by every doctor, so the choice is kept on the laptop (localStorage), not the account, and is not
// forgotten on sign-out. It counts for the clinic day it was made on: the next day the laptop asks
// again, as another doctor may be using it.
interface ConsultDoctorState {
  doctor: string | null;
  // Host calendar day (YYYY-MM-DD) the doctor was chosen on.
  day: string | null;
  set: (doctor: string) => void;
}

export const useConsultDoctorStore = create<ConsultDoctorState>()(
  persist(
    (set) => ({
      doctor: null,
      day: null,
      set: (doctor) => set({ doctor, day: hostToday() }),
    }),
    { name: "veasna-consult-doctor", storage: createJSONStorage(() => localStorage) },
  ),
);

/** This laptop's doctor for today, or null when none has been chosen today. */
export function useTodaysConsultDoctor(): string | null {
  const { doctor, day } = useConsultDoctorStore();
  return doctor && day === hostToday() ? doctor : null;
}

/** "Dr Lim Huai Yang, Dr Nadia Wong"; "" for none. */
export function formatDoctors(names: readonly string[] | null | undefined): string {
  return (names ?? []).join(", ");
}
