import { backend_url } from "@/constants/env_variable";
import { useUserStore } from "@/stores/useUserStore";
import type { PrintableReferral } from "@/components/doctors-consultation/ReferralDocument";
import type { Signature } from "@/lib/types/consultation";
import type { PatientInfo } from "@/lib/types/patient";
import { apiFetch, readError } from "@/lib/api/request";

// Which saved referrals to print: one day, a period (both days included), every date, or the
// referrals of the given visits (one destination's list on Analytics).
export type ReferralRange =
  | { kind: "date"; date: string }
  | { kind: "period"; from: string; to: string }
  | { kind: "all" }
  | { kind: "visits"; visitIds: number[] };

interface ReferralRow {
  visit_id: number;
  patient_id: number;
  english_name?: string;
  khmer_name?: string;
  sex: PatientInfo["sex"];
  address: string | null;
  date_of_birth: string | null;
  date_of_birth_estimated?: boolean;
  referral_date: string | null;
  referral_type: string;
  illness: string;
  duration: string;
  reason: string;
  signature: Signature | null;
  signer_name: string | null;
  signer_id: number | null;
  signed_at: string | null;
  doctor_name?: string | null;
  has_at_risk_card?: boolean | null;
  has_hef?: boolean | null;
  has_nssf?: boolean | null;
  visit_date?: string | null;
}

// Saved referrals in the range, oldest first, ready to print.
export async function getReferrals(range: ReferralRange): Promise<PrintableReferral[]> {
  const token = useUserStore.getState().user?.token;
  if (!token) throw new Error("User not authenticated");
  const params = new URLSearchParams();
  if (range.kind === "date") params.set("date", range.date);
  else if (range.kind === "period") { params.set("from", range.from); params.set("to", range.to); }
  else if (range.kind === "visits") params.set("visit_ids", range.visitIds.join(","));
  else params.set("all", "true");
  const response = await apiFetch(`${backend_url}/api/visits/referrals?${params}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!response.ok) throw new Error(await readError(response, "Unable to load referrals. Please try again."));
  const rows: ReferralRow[] = await response.json();
  return rows.map(row => ({
    visitId: row.visit_id,
    patient: {
      id: row.patient_id, face_id: null, lastUpdated: "",
      english_name: row.english_name, khmer_name: row.khmer_name, sex: row.sex,
      address: row.address, date_of_birth: row.date_of_birth ?? "",
      date_of_birth_estimated: row.date_of_birth_estimated ?? false,
    },
    referral: {
      referralDate: row.referral_date ?? "",
      referralType: (row.referral_type ?? "").split("\n").map(value => value.trim()).filter(Boolean),
      illness: row.illness ?? "", duration: row.duration ?? "", reason: row.reason ?? "",
      signature: row.signature, signerName: row.signer_name, signerId: row.signer_id, signedAt: row.signed_at,
      doctorName: row.doctor_name ?? null,
    },
    hef: { hasAtRiskCard: row.has_at_risk_card ?? null, hasHef: row.has_hef ?? null, hasNssf: row.has_nssf ?? null },
    visitDate: row.visit_date ?? null,
  }));
}
