const { normalizeVitals } = require('../utils/vitals');

const FIRST = { height: 160, weight: 50, bmi: 19.5, bp_systolic: 150, bp_diastolic: 85, temperature: 37, below_3rd_percentile: false };

describe('normalizeVitals: the optional second blood pressure reading', () => {
  test('no second reading is stored as null', () => {
    expect(normalizeVitals(FIRST).values).toMatchObject({ bp_systolic_2: null, bp_diastolic_2: null });
    expect(normalizeVitals({ ...FIRST, bp_systolic_2: '', bp_diastolic_2: ' ' }).values)
      .toMatchObject({ bp_systolic_2: null, bp_diastolic_2: null });
  });

  test('a second reading after a high first reading is kept', () => {
    expect(normalizeVitals({ ...FIRST, bp_systolic_2: '138', bp_diastolic_2: 88 }).values)
      .toMatchObject({ bp_systolic: 150, bp_systolic_2: 138, bp_diastolic_2: 88 });
  });

  test('a high diastolic alone is enough to take a second reading', () => {
    const first = { ...FIRST, bp_systolic: 120, bp_diastolic: 90 };
    expect(normalizeVitals({ ...first, bp_systolic_2: 118, bp_diastolic_2: 84 }).values).toMatchObject({ bp_systolic_2: 118 });
  });

  test('both numbers are needed', () => {
    expect(normalizeVitals({ ...FIRST, bp_systolic_2: 138 }).error).toMatch(/both a systolic and a diastolic/);
    expect(normalizeVitals({ ...FIRST, bp_diastolic_2: 88 }).error).toMatch(/both a systolic and a diastolic/);
    expect(normalizeVitals({ ...FIRST, bp_systolic_2: 138.5, bp_diastolic_2: 88 }).error).toMatch(/whole number/);
  });

  test('refused when the first reading is not high', () => {
    const first = { ...FIRST, bp_systolic: 139, bp_diastolic: 89 };
    expect(normalizeVitals({ ...first, bp_systolic_2: 130, bp_diastolic_2: 80 }).error).toMatch(/only taken when the first is high/);
  });
});
