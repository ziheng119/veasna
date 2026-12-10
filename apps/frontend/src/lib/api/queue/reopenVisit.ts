import { backend_url } from "@/constants/env_variable";
import { StationId } from "@/constants/stations";
import { clearQueueCache } from "./getQueue";
import { apiFetch, readError } from "@/lib/api/request";

export interface ReopenedVisit {
  visit_id: number;
  current_station: StationId;
  stations: StationId[];
}

/**
 * Brings a visit finished or discharged today back into screening, waiting at `station` (one of the
 * stations on its route). Rejects with the server's reason, e.g. when the visit is from an earlier day.
 */
export async function reopenVisit(visitId: number, station: StationId, token: string): Promise<ReopenedVisit> {
  const res = await apiFetch(`${backend_url}/api/queue/${visitId}/reopen`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ station }),
  });
  if (!res.ok) {
    throw new Error(await readError(res, "Could not bring the patient back into screening"));
  }
  clearQueueCache();
  return res.json();
}
