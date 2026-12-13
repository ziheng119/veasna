// utils/vitals.js
// Validation shared by registration (POST /api/visits) and admin vitals edits
// (PUT /api/visits/:visitId/vitals), so both store vitals under the same rules.

function parseNumber(value) {
  if (value === null || value === undefined) return null;
  const num = typeof value === 'number' ? value : Number.parseFloat(String(value).trim());
  return Number.isFinite(num) ? num : null;
}

function parseInteger(value) {
  if (value === null || value === undefined) return null;
  const num = typeof value === 'number' ? value : Number.parseInt(String(value).trim(), 10);
  return Number.isInteger(num) ? num : null;
}

const VITALS_ERROR = 'Invalid vitals payload. Please provide valid numeric values and below_3rd_percentile.';

// A reading at or above either number is high, and is measured a second time to confirm it.
// Matches HIGH_BP in the frontend (lib/bloodPressure.ts).
const HIGH_BP = { systolic: 140, diastolic: 90 };
const isHighBp = (systolic, diastolic) => systolic >= HIGH_BP.systolic || diastolic >= HIGH_BP.diastolic;

const blank = (value) => value === null || value === undefined || String(value).trim() === '';

// The optional second reading: { values: { bp_systolic_2, bp_diastolic_2 } } (both null when not
// taken), or { error }. Both numbers are given together, and only after a high first reading.
function normalizeSecondBp(input, first) {
  if (blank(input?.bp_systolic_2) && blank(input?.bp_diastolic_2)) {
    return { values: { bp_systolic_2: null, bp_diastolic_2: null } };
  }
  const systolic = parseInteger(input?.bp_systolic_2);
  const diastolic = parseInteger(input?.bp_diastolic_2);
  if (systolic === null || diastolic === null || systolic <= 0 || diastolic <= 0) {
    return { error: 'The second blood pressure reading needs both a systolic and a diastolic whole number.' };
  }
  if (!isHighBp(first.bp_systolic, first.bp_diastolic)) {
    return { error: `A second blood pressure reading is only taken when the first is high (${HIGH_BP.systolic}/${HIGH_BP.diastolic} or above).` };
  }
  return { values: { bp_systolic_2: systolic, bp_diastolic_2: diastolic } };
}

// Returns { values } with every measurement parsed and positive, or { error }.
function normalizeVitals(input) {
  const values = {
    height: parseNumber(input?.height),
    weight: parseNumber(input?.weight),
    bmi: parseNumber(input?.bmi),
    bp_systolic: parseInteger(input?.bp_systolic),
    bp_diastolic: parseInteger(input?.bp_diastolic),
    temperature: parseNumber(input?.temperature),
    below_3rd_percentile: typeof input?.below_3rd_percentile === 'boolean' ? input.below_3rd_percentile : null,
    notes: input?.notes ?? null,
  };
  const measurements = ['height', 'weight', 'bmi', 'bp_systolic', 'bp_diastolic', 'temperature'];
  if (measurements.some((field) => values[field] === null || values[field] <= 0) || values.below_3rd_percentile === null) {
    return { error: VITALS_ERROR };
  }
  const second = normalizeSecondBp(input, values);
  if (second.error) return second;
  return { values: { ...values, ...second.values } };
}

module.exports = { normalizeVitals, isHighBp, HIGH_BP };
