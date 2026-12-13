import { backend_url } from "@/constants/env_variable";
import { useUserStore } from "@/stores/useUserStore";
import { apiFetch } from "@/lib/api/request";

// What each station saved for a visit, read-only (GET /api/visits/summary/:visit_id). Each part is
// null (prescriptions: []) when that station saved nothing.
export interface VisitSummary {
  consultation: { notes: string | null; condition_categories: string[] | null; doctor_initials: string[] } | null;
  referral: {
    referral_type: string; referral_date: string | null; illness: string; duration: string; reason: string;
    doctor_name: string | null;
  } | null;
  physiotherapy: { notes: string | null; painpoints: number } | null;
  dental: { notes: string; referral_needed: boolean } | null;
  seva: {
    left_without_pinhole: string | null; right_without_pinhole: string | null;
    left_with_pinhole: string | null; right_with_pinhole: string | null;
    left_with_glasses: string | null; right_with_glasses: string | null;
    diagnosis: string; referral: string | null; date_of_referral: string | null;
    refer_optician: boolean; notes: string | null;
  } | null;
  prescriptions: { drug_name: string; quantity: number; unit: string | null; instructions: string; status: "pending" | "dispensed" }[];
}

export async function getVisitSummary(visitId: number, signal?: AbortSignal): Promise<VisitSummary> {
  const token = useUserStore.getState().user?.token;
  const res = await apiFetch(`${backend_url}/api/visits/summary/${visitId}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });
  if (!res.ok) throw new Error(`Couldn't load the visit summary (${res.status})`);
  return res.json();
}
