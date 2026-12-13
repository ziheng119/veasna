// utils/consultDoctor.js
// The doctor saving Consult notes, by name. A screening day's account is shared by every doctor,
// so each Consult laptop asks its doctor to pick their name from the referral doctors list and
// sends it with the notes (consultation.doctor_names keeps every doctor who saved them, in order).
// The list can change during the day, so any short name is accepted, as for a referral's doctor.

const MAX_DOCTOR_NAME = 100;

// Trimmed, spaces collapsed. Returns { value } (null when none was sent) or { error }.
function readDoctorName(raw) {
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw !== 'string') return { error: "The doctor's name must be text." };
  const value = raw.trim().replace(/\s+/g, ' ');
  if (!value) return { value: null };
  if (value.length > MAX_DOCTOR_NAME) return { error: `The doctor's name must be at most ${MAX_DOCTOR_NAME} characters.` };
  return { value };
}

module.exports = { readDoctorName, MAX_DOCTOR_NAME };
