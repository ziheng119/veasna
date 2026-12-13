// Visual acuity is stored as a Snellen fraction. Readings are taken in metres on a 6-metre chart
// ("6/6", "6/7.5", "6/60"). Readings saved before 13 Dec 2026 in feet ("20/40") are kept exactly as
// recorded: re-saving one unchanged is accepted, but a new or changed reading must be in metres.
const SNELLEN_PATTERN = /^\d+(\.\d+)?\/\d+(\.\d+)?$/;
const METRES_PATTERN = /^6\/\d+(\.\d+)?$/;
const METRES_EXAMPLE = '6/6 or 6/12';

function isBlank(value) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

// Returns the fraction without spaces, or null when the value is not a fraction.
function normalizeSnellen(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/\s+/g, '');
  return SNELLEN_PATTERN.test(compact) ? compact : null;
}

// Returns the metres fraction without spaces ("6/7.5"), or null for anything else.
function normalizeSnellenMetres(value) {
  const fraction = normalizeSnellen(value);
  return fraction && METRES_PATTERN.test(fraction) ? fraction : null;
}

// Normalizes each named field of `source`. A blank field (reading not taken yet) becomes null.
// A filled field must be in metres, unless it is the value already saved for it (`saved`, the
// record's current row), which is kept as recorded. Returns { values } or { error }.
function normalizeSnellenFields(source, fields, saved = {}) {
  const values = {};
  for (const field of fields) {
    if (isBlank(source[field])) {
      values[field] = null;
      continue;
    }
    const metres = normalizeSnellenMetres(source[field]);
    const unchanged = saved?.[field] != null && normalizeSnellen(source[field]) === normalizeSnellen(saved[field]);
    if (!metres && !unchanged) {
      return { error: `${field} must be a Snellen reading in metres such as ${METRES_EXAMPLE}, or left blank` };
    }
    values[field] = metres ?? saved[field];
  }
  return { values };
}

module.exports = { normalizeSnellen, normalizeSnellenMetres, normalizeSnellenFields, METRES_EXAMPLE };
