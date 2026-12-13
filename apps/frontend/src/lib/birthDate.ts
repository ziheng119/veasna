import { hostToday } from "@/stores/useHostClockStore";
import { calculateAge } from "@/helper/calculate_age";

// Dates of birth are typed as DD/MM/YYYY (or picked: decade, year, month, day) and stored as
// YYYY-MM-DD. Used on Registration and Patient Details (components/shared/DateOfBirthInput.tsx).

// Oldest age accepted, as on the registration form's Age field.
export const MAX_AGE_YEARS = 130;

export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Day, month and year: their most digits.
const PART_LENGTHS = [2, 2, 4];
const SEPARATOR = /[/.\-\s]/;

/**
 * Tidies what was typed into DD/MM/YYYY as the user types: a slash goes in once the next part
 * starts ("1312" -> "13/12"), and a separator typed after one digit pads it ("1/2/" -> "01/02/").
 * Anything that is not a digit or a separator is dropped, and so are digits past the year.
 */
export function tidyTypedDate(raw: string): string {
  const parts = [""];
  for (const char of raw) {
    const index = parts.length - 1;
    if (/\d/.test(char)) {
      if (parts[index].length < PART_LENGTHS[index]) parts[index] += char;
      else if (parts.length < 3) parts.push(char);
    } else if (SEPARATOR.test(char) && parts[index] && parts.length < 3) {
      parts[index] = parts[index].padStart(2, "0");
      parts.push("");
    }
  }
  return parts.join("/");
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
const pad = (n: number) => String(n).padStart(2, "0");

export function toIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;
}

// Earliest and latest dates of birth accepted, YYYY-MM-DD: today on the host's calendar, and
// MAX_AGE_YEARS before it.
export function birthDateLimits(today = hostToday()) {
  const year = Number(today.slice(0, 4));
  return { earliest: `${year - MAX_AGE_YEARS}${today.slice(4)}`, latest: today };
}

export type TypedDate =
  | { state: "empty" }
  | { state: "incomplete"; message: string }
  | { state: "invalid"; message: string }
  | { state: "valid"; iso: string };

/** What a typed DD/MM/YYYY date of birth is: empty, still being typed, not a real date, or valid. */
export function readTypedDate(text: string, today = hostToday()): TypedDate {
  const trimmed = text.trim();
  if (!trimmed) return { state: "empty" };
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (!match) return { state: "incomplete", message: "Finish the date as DD/MM/YYYY, with the year in full, e.g. 05/03/1985." };
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12) return { state: "invalid", message: "The month must be from 01 to 12." };
  if (day < 1 || day > daysInMonth(year, month)) return { state: "invalid", message: `${MONTH_NAMES[month - 1]} ${year} has no day ${day}.` };
  const iso = toIsoDate(year, month, day);
  const { earliest, latest } = birthDateLimits(today);
  if (iso > latest) return { state: "invalid", message: "The date of birth can't be in the future." };
  if (iso < earliest) return { state: "invalid", message: `That would make the patient older than ${MAX_AGE_YEARS}. Check the year.` };
  return { state: "valid", iso };
}

/** "1985-03-05" (or a full timestamp) -> "05/03/1985"; "" for no date. */
export function isoToTyped(iso: string | null | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

/**
 * "Age 45, DOB unknown" for a date of birth worked out from an age (saved as 1 January of the year,
 * date_of_birth_estimated), shown instead of that made-up date; null for a real date or none.
 * `age` defaults to today's; pass the age at the visit where a list shows that.
 */
export function unknownBirthDateText(
  dateOfBirth: string | null | undefined,
  estimated: boolean | null | undefined,
  age: number | null = dateOfBirth ? calculateAge(dateOfBirth) : null,
): string | null {
  if (!estimated || !dateOfBirth) return null;
  // Non-breaking spaces: a narrow column breaks it only after the comma ("Age 45," / "DOB unknown").
  return age === null ? "DOB\u00a0unknown" : `Age\u00a0${age}, DOB\u00a0unknown`;
}
