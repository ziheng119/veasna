import { backend_url } from "@/constants/env_variable";
import { apiFetch } from "@/lib/api/request";

// Cache for patient data
const cachedPatients: Record<number, any> = {};
const cachedETags: Record<number, string> = {};

export async function getPatient(patientId: number, token: string) {
  const cacheKey = patientId;

  try {
    const headers: HeadersInit = {
      'Authorization': `Bearer ${token}`,
    };

    if (cachedETags[cacheKey]) {
      headers['If-None-Match'] = cachedETags[cacheKey];
    }

    const res = await apiFetch(`${backend_url}/api/patient/${patientId}`, {
      cache: "no-cache",
      headers,
    });

    if (res.status === 304 && cachedPatients[cacheKey]) {
      return cachedPatients[cacheKey];
    }

    if (res.status === 404) {
      console.error(`Patient ${patientId} not found`);
      return null;
    }

    if (!res.ok) {
      throw new Error(`Failed to fetch patient: ${res.statusText}`);
    }

    const data = await res.json();

    cachedPatients[cacheKey] = data;
    cachedETags[cacheKey] = res.headers.get('ETag') || '';

    return data;
  } catch (err: any) {
    console.error('GET Patient (Error):', err);

    // Fallback to cached data if available
    if (cachedPatients[cacheKey]) {
      console.warn(`Returning cached patient ${patientId} due to fetch failure.`);
      return cachedPatients[cacheKey];
    }

    return null;
  }
}

// Clear cache for a specific patient (useful after updates)
export function clearPatientCache(patientId: number) {
  delete cachedPatients[patientId];
  delete cachedETags[patientId];
}

// Clear all patient cache
export function clearAllPatientCache() {
  Object.keys(cachedPatients).forEach(key => {
    delete cachedPatients[Number(key)];
  });
  Object.keys(cachedETags).forEach(key => {
    delete cachedETags[Number(key)];
  });
}