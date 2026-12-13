// utils/doctorInitials.js
// Initials of the doctor saving Consult notes. A screening day's account is shared by every doctor,
// so each Consult laptop asks its doctor for their initials and sends them with the notes
// (consultation.doctor_initials keeps every doctor who saved them, in order).

const MAX_LENGTH = 10;
// Letters (any script, with their vowel and accent marks), then spaces, dots, apostrophes and
// hyphens after the first: "LHY", "J.-P. M", "សុ".
const PATTERN = /^\p{L}[\p{L}\p{M} .'-]*$/u;

// Upper-cased and trimmed, spaces collapsed. Returns { value } (null when none was sent) or { error }.
function readDoctorInitials(raw) {
  if (raw === undefined || raw === null || raw === '') return { value: null };
  if (typeof raw !== 'string') return { error: 'doctor_initials must be text.' };
  const value = raw.trim().replace(/\s+/g, ' ').toLocaleUpperCase();
  if (!value) return { value: null };
  if (value.length > MAX_LENGTH || !PATTERN.test(value)) {
    return { error: `Doctor's initials must be letters, at most ${MAX_LENGTH} characters, e.g. LHY.` };
  }
  return { value };
}

module.exports = { readDoctorInitials, MAX_DOCTOR_INITIALS_LENGTH: MAX_LENGTH };
