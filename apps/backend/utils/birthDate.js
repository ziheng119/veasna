// utils/birthDate.js
// A patient's date of birth, typed as a date or, when they don't know it, as an age. An age is
// saved as 1 January of (this year - age), marked as estimated (migration 043).
const { isIsoDate, localDate } = require('./validation');

const MAX_AGE = 130;

const blank = (value) => value === null || value === undefined || String(value).trim() === '';

// 1 January of the year someone of this age (in whole years) was born, by the host's date.
function estimatedBirthDate(age, today = localDate()) {
  return `${Number(today.slice(0, 4)) - age}-01-01`;
}

// { date_of_birth, age } -> { date: 'YYYY-MM-DD' | null, estimated: boolean, given: 'date' | 'age' | null }
// or { error }. A date wins over an age; neither is required.
function readBirthDate({ date_of_birth, age } = {}, today = localDate()) {
  if (!blank(date_of_birth)) {
    if (!isIsoDate(date_of_birth)) return { error: 'date_of_birth must be a valid YYYY-MM-DD date.' };
    return { date: date_of_birth, estimated: false, given: 'date' };
  }
  if (!blank(age)) {
    const years = Number(String(age).trim());
    if (!Number.isInteger(years) || years < 0 || years > MAX_AGE) {
      return { error: `age must be a whole number of years from 0 to ${MAX_AGE}.` };
    }
    return { date: estimatedBirthDate(years, today), estimated: true, given: 'age' };
  }
  return { date: null, estimated: false, given: null };
}

module.exports = { MAX_AGE, estimatedBirthDate, readBirthDate };
