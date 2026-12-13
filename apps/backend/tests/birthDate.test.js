const { readBirthDate, estimatedBirthDate } = require('../utils/birthDate');

describe('date of birth, or an age when it is unknown', () => {
  const today = '2026-12-13';

  test('an age is saved as 1 January of the birth year, estimated', () => {
    expect(estimatedBirthDate(45, today)).toBe('1981-01-01');
    expect(readBirthDate({ age: '45' }, today)).toEqual({ date: '1981-01-01', estimated: true, given: 'age' });
    expect(readBirthDate({ age: 0 }, today)).toEqual({ date: '2026-01-01', estimated: true, given: 'age' });
    expect(readBirthDate({ date_of_birth: '', age: ' 7 ' }, today)).toMatchObject({ date: '2019-01-01', estimated: true });
  });

  test('a date wins over an age', () => {
    expect(readBirthDate({ date_of_birth: '1990-03-07', age: '45' }, today))
      .toEqual({ date: '1990-03-07', estimated: false, given: 'date' });
  });

  test('neither is fine', () => {
    expect(readBirthDate({}, today)).toEqual({ date: null, estimated: false, given: null });
    expect(readBirthDate({ date_of_birth: null, age: '' }, today)).toEqual({ date: null, estimated: false, given: null });
  });

  test.each([['-1'], ['131'], ['4.5'], ['abc']])('age %p is refused', (age) => {
    expect(readBirthDate({ age }, today).error).toMatch(/whole number of years from 0 to 130/);
  });

  test('a malformed date is refused', () => {
    expect(readBirthDate({ date_of_birth: '07/03/1990' }, today).error).toMatch(/YYYY-MM-DD/);
    expect(readBirthDate({ date_of_birth: '2025-02-29' }, today).error).toMatch(/YYYY-MM-DD/);
  });
});
