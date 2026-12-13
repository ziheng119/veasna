import { backend_url } from "@/constants/env_variable";
import { SevaReferral } from "@/constants/sevaReferral";
import { apiFetch } from "@/lib/api/request";

export interface SevaReferralRow {
  visit_id: number;
  patient_id: number;
  referral: SevaReferral; // an id on the seva_referrals list
  diagnosis: string;
  date_of_referral: string | null;
  visit_date: string;
  queue_no: string;
  english_name: string | null;
  khmer_name: string | null;
  date_of_birth: string | null;
  date_of_birth_estimated?: boolean;
  sex: "M" | "F" | null;
  phone_number: string | null;
  face_id: string | null;
}

// Patients that Seva has marked for referral, newest visit first.
export async function getSevaReferrals(token: string): Promise<SevaReferralRow[]> {
  const res = await apiFetch(`${backend_url}/api/visits/seva-referrals`, {
    cache: "no-cache",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch SEVA referrals: ${res.status}`);
  }
  return res.json();
}
