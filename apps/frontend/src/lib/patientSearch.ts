import { PatientInfo } from "@/lib/types/patient";
import { compareQueueNumbers, isValidQueueNo } from "@/lib/queueNumber";

/**
 * Whether a patient matches the Patient List search: their English or Khmer name contains the
 * text, or, when the text is a queue number ("12", "012", "12A"), their queue number on the day
 * shown is exactly it ("12" finds 12, not 112 or 120).
 */
export function matchesPatientSearch(patient: PatientInfo, term: string): boolean {
  const text = term.trim().toLowerCase();
  if (!text) return true;
  const names = [patient.english_name, patient.khmer_name].map((name) => name?.toLowerCase() ?? "");
  if (names.some((name) => name.includes(text))) return true;
  return isValidQueueNo(text) && !!patient.queue_no && compareQueueNumbers(patient.queue_no, text) === 0;
}
