// Blood pressure screening rules shared by Registration, the station summary and Patient Details.
// A screening threshold, not a diagnosis: the doctor at Consult decides.

// A reading at or above either number is high. Matches HIGH_BP in the backend (utils/vitals.js).
export const HIGH_BP = { systolic: 140, diastolic: 90 } as const;

type Reading = { systolic: unknown; diastolic: unknown };
type SavedReadings = {
  bp_systolic?: unknown; bp_diastolic?: unknown;
  bp_systolic_2?: unknown; bp_diastolic_2?: unknown;
};

const filled = (value: unknown) => value !== null && value !== undefined && String(value).trim() !== "";

/** Both numbers are filled in and whole, and one is at or above HIGH_BP. */
export function isHighBp({ systolic, diastolic }: Reading): boolean {
  if (!filled(systolic) || !filled(diastolic)) return false;
  const s = Number(systolic);
  const d = Number(diastolic);
  if (!Number.isInteger(s) || !Number.isInteger(d)) return false;
  return s >= HIGH_BP.systolic || d >= HIGH_BP.diastolic;
}

const first = (v: SavedReadings): Reading => ({ systolic: v.bp_systolic, diastolic: v.bp_diastolic });
const second = (v: SavedReadings): Reading | null =>
  filled(v.bp_systolic_2) && filled(v.bp_diastolic_2) ? { systolic: v.bp_systolic_2, diastolic: v.bp_diastolic_2 } : null;

/** "152/96", or "152/96, then 138/88" with a second reading; "" without a first reading. */
export function formatBp(v: SavedReadings): string {
  if (!filled(v.bp_systolic) || !filled(v.bp_diastolic)) return "";
  const retake = second(v);
  const text = `${v.bp_systolic}/${v.bp_diastolic}`;
  return retake ? `${text}, then ${retake.systolic}/${retake.diastolic}` : text;
}

/** High when every reading taken is high: the second reading has to confirm the first. */
export function bpConfirmedHigh(v: SavedReadings): boolean {
  const retake = second(v);
  return isHighBp(first(v)) && (!retake || isHighBp(retake));
}
