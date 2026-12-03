import { backend_url } from "@/constants/env_variable";
import { apiFetch } from "@/lib/api/request";

// Cache for visit data
const cachedVisits: Record<number, any> = {};
const cachedVisitETags: Record<number, string> = {};

export async function getVisit(visitId: number, token: string) {
  const cacheKey = visitId;

  try {
    const headers: HeadersInit = {
      'Authorization': `Bearer ${token}`,
    };

    if (cachedVisitETags[cacheKey]) {
      headers['If-None-Match'] = cachedVisitETags[cacheKey];
    }

    const res = await apiFetch(`${backend_url}/api/patient/visit/${visitId}`, {
      headers,
    });

    if (res.status === 304 && cachedVisits[cacheKey]) {
      return cachedVisits[cacheKey];
    }

    if (res.status === 404) {
      console.error(`Visit ${visitId} not found`);
      return null;
    }

    if (!res.ok) {
      throw new Error(`Failed to fetch visit: ${res.statusText}`);
    }

    const data = await res.json();

    cachedVisits[cacheKey] = data;
    cachedVisitETags[cacheKey] = res.headers.get('ETag') || '';

    return data;
  } catch (err: any) {
    console.error('GET Visit (Error):', err);

    // Fallback to cached data if available
    if (cachedVisits[cacheKey]) {
      console.warn(`Returning cached visit ${visitId} due to fetch failure.`);
      return cachedVisits[cacheKey];
    }

    return null;
  }
}

// Clear cache for a specific visit
export function clearVisitCache(visitId: number) {
  delete cachedVisits[visitId];
  delete cachedVisitETags[visitId];
}