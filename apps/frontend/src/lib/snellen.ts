// Visual acuity is recorded as a Snellen fraction in metres (6-metre chart) such as "6/6" or "6/12".
// The chart lines offered in forms are an editable list (useFormOptions("snellen")). Readings saved
// in feet ("20/40") before 13 Dec 2026 stay as recorded; the host accepts one sent back unchanged.

const SNELLEN_PATTERN = /^\d+(\.\d+)?\/\d+(\.\d+)?$/;
const METRES_PATTERN = /^6\/\d+(\.\d+)?$/;

// Returns the fraction without spaces, or null when the value is not a fraction.
export function normalizeSnellen(value: string): string | null {
  const compact = (value ?? "").replace(/\s+/g, "");
  return SNELLEN_PATTERN.test(compact) ? compact : null;
}

// Returns the metres fraction without spaces ("6/7.5"), or null for anything else.
export function normalizeSnellenMetres(value: string): string | null {
  const fraction = normalizeSnellen(value);
  return fraction && METRES_PATTERN.test(fraction) ? fraction : null;
}

// Normalizes every field. Blank fields (reading not taken yet) stay blank;
// returns null if any filled field is not a Snellen fraction.
export function normalizeSnellenFields<K extends string>(fields: Record<K, string>): Record<K, string> | null {
  const result = {} as Record<K, string>;
  for (const key of Object.keys(fields) as K[]) {
    const raw = (fields[key] ?? "").trim();
    if (!raw) {
      result[key] = "";
      continue;
    }
    const normalized = normalizeSnellen(raw);
    if (!normalized) return null;
    result[key] = normalized;
  }
  return result;
}

export const SNELLEN_ERROR = "Visual acuity must be a reading in metres such as 6/6 or 6/12, or left unselected.";
