import { backend_url } from "@/constants/env_variable";
import { PatientInfo } from "@/lib/types/patient";
import { clearPatientCache } from "./getPatients";
import { apiFetch, readError } from "@/lib/api/request";

// `expectedUpdatedAt`: the last_updated_at of the details shown when editing started. If the
// patient was saved on another device since, the host refuses (409) and `conflict` is true.
export async function updatePatient(
  patientId: number,
  // age: typed when the date of birth is unknown (saved as 1 January of the year, estimated).
  patientData: Partial<PatientInfo> & { age?: string },
  token: string,
  expectedUpdatedAt?: string,
) {
  try {
    const payload = {
      english_name: patientData.english_name ?? '',
      khmer_name: patientData.khmer_name ?? null,
      date_of_birth: patientData.date_of_birth ?? null,
      age: patientData.age?.trim() || null,
      sex: patientData.sex ?? '',
      phone_number: patientData.phone_number ?? null,
      address: patientData.address ?? null,
      nid: patientData.nid ?? null,
      expected_updated_at: expectedUpdatedAt,
    };

    const res = await apiFetch(`${backend_url}/api/patient/${patientId}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 404) {
      console.error(`Patient ${patientId} not found`);
      return { success: false, error: 'Patient not found' };
    }

    if (res.status === 409) {
      return { success: false, conflict: true, error: await readError(res, "Saved on another device. Cancel to see the saved details.") };
    }

    if (!res.ok) {
      throw new Error(await readError(res, "Failed to update patient"));
    }

    const data = await res.json();

    // Clear cache for this patient to force fresh data on next fetch
    clearPatientCache(patientId);

    return { success: true, data };
  } catch (err: any) {
    console.error('UPDATE Patient (Error):', err);
    return { 
      success: false, 
      error: err.message || 'An error occurred while updating patient' 
    };
  }
}
