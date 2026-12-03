import { backend_url } from "@/constants/env_variable";
import { Vitals } from "@/lib/types/vitals";
import formatDate from "@/helper/format_date";
import { useUserStore } from "@/stores/useUserStore";
import { apiFetch } from "@/lib/api/request";

// Cache for vitals per patientId + visitId
const cachedVitals: Record<string, Vitals> = {};
const cachedETags: Record<string, string> = {};

export async function getVitals(patientId: number, visitId: number): Promise<Vitals | null> {
  const cacheKey = `${patientId}_${visitId}`;

  try {
    const token = useUserStore.getState().user?.token;
    const headers: HeadersInit = {};

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (cachedETags[cacheKey]) {
      headers['If-None-Match'] = cachedETags[cacheKey];
    }

    const res = await apiFetch(`${backend_url}/api/visits/vitals/${patientId}/${visitId}`, { headers });

    if (res.status === 304 && cachedVitals[cacheKey]) {
      return cachedVitals[cacheKey];
    }

    if (!res.ok) {
      if (res.status === 404) return null;
      throw new Error(`Network response was not ok: ${res.status} ${res.statusText}`);
    }

    const json = await res.json();

    const data: Vitals = {
      ...json,
      last_updated_at: formatDate(json.last_updated_at),
      created_at: formatDate(json.created_at),
    };

    cachedVitals[cacheKey] = data;
    cachedETags[cacheKey] = res.headers.get('ETag') || '';

    return data;

  } catch (err) {
    console.error("GET Vitals (Error):", err);

    // Fallback to cached data if available
    if (cachedVitals[cacheKey]) {
      console.warn(`⚠️ Returning cached vitals for patient ${patientId} visit ${visitId} due to fetch failure.`);
      return cachedVitals[cacheKey];
    }

    return null;
  }
}
