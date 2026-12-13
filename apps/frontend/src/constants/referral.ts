// Places a doctor can refer a patient to outside the screening, on referral days: an editable list
// (Station data page, useFormOptions("referral_destinations")), by default Preah Ang Duong
// Hospital and Samdech Ov Referral Hospital. Physiotherapy is referred within the screening from
// the Consult page instead, and an optician at Partner NGO ("Suspected myopia" → "Send to optician"). Stored on the referral as newline-separated text.
// Referrals saved earlier keep whatever names they were saved with (e.g. "SEVA").

// Destinations as stored in referral.referral_type (one per line).
export function parseReferralDestinations(referralType: string | null | undefined): string[] {
  return (referralType ?? "").split("\n").map((item) => item.trim()).filter(Boolean);
}

// The days a referred patient can be seen at the hospital, as YYYY-MM-DD. The doctor picks one on
// the referral (none is picked to start with); it is printed beside the hospital on the letter.
// Fixed for this clinic trip: change them here for the next one.
export const REFERRAL_DATES = ["2026-12-16", "2026-12-17"] as const;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-16" -> "16 December 2026", whatever the device's language. Other text is returned as is. */
export function formatReferralDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match || !MONTHS[Number(match[2]) - 1]) return isoDate;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

// The longest "Reason for referral" that still keeps the printed letter on one A4 page. Measured on
// 13 Dec 2026 by printing a letter with every field filled (long names and address, two hospitals,
// unsigned) and a reason in paragraphs: 1,340 characters fit, so 1,200 leaves room for a few more
// line breaks. Many short lines (a list) take more room than their characters; such a letter grows
// onto a second page rather than being cut off.
export const MAX_REFERRAL_REASON = 1200;
