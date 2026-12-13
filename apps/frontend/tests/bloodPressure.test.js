// A high blood pressure is measured a second time to confirm it (lib/bloodPressure.ts). The station
// summary shows both readings, and calls them high only when both are high.
const React = require('react');
const { act, create } = require('react-test-renderer');
const { isHighBp, formatBp, bpConfirmedHigh } = require('../src/lib/bloodPressure');

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('blood pressure rules', () => {
  test.each([
    [['139', '89'], false], [['140', '70'], true], [['120', '90'], true],
    [['150', ''], false], [['', ''], false], [['150.5', '80'], false], [[160, 100], true],
  ])('isHighBp(%j) -> %p', ([systolic, diastolic], expected) => expect(isHighBp({ systolic, diastolic })).toBe(expected));

  test('formats one or two readings', () => {
    expect(formatBp({ bp_systolic: 128, bp_diastolic: 82 })).toBe('128/82');
    expect(formatBp({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: 138, bp_diastolic_2: 88 })).toBe('152/96, then 138/88');
    expect(formatBp({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: null, bp_diastolic_2: null })).toBe('152/96');
    expect(formatBp({})).toBe('');
  });

  test('is high only when every reading taken is high', () => {
    expect(bpConfirmedHigh({ bp_systolic: 152, bp_diastolic: 96 })).toBe(true);
    expect(bpConfirmedHigh({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: 145, bp_diastolic_2: 85 })).toBe(true);
    expect(bpConfirmedHigh({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: 138, bp_diastolic_2: 88 })).toBe(false);
    expect(bpConfirmedHigh({ bp_systolic: 128, bp_diastolic: 82 })).toBe(false);
  });
});

describe('station summary', () => {
  const vitals = { current: null };
  jest.mock('../src/lib/api/visit/getVitals', () => ({ getVitals: () => Promise.resolve(vitals.current) }));
  jest.mock('../src/lib/api/patients/getPatient', () => ({ getPatient: () => Promise.resolve(null) }));
  const RegistrationSummary = require('../src/components/shared/RegistrationSummary').default;

  const render = async (v) => {
    vitals.current = v;
    let tree;
    await act(async () => { tree = create(React.createElement(RegistrationSummary, { patient: { patient_id: 1, visit_id: 1 } })); });
    return JSON.stringify(tree.toJSON());
  };

  test('shows both readings, marked high when both are high', async () => {
    const text = await render({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: 148, bp_diastolic_2: 92 });
    expect(text).toContain('152/96, then 148/92');
    expect(text).toContain('high');
  });

  test('a normal second reading is not marked high', async () => {
    const text = await render({ bp_systolic: 152, bp_diastolic: 96, bp_systolic_2: 138, bp_diastolic_2: 88 });
    expect(text).toContain('152/96, then 138/88');
    expect(text).not.toContain('high');
  });
});
