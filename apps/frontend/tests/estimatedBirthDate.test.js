// A patient who doesn't know their date of birth is registered by age, saved as 1 January of the
// year and marked estimated. Screens show "Age 45, DOB unknown" instead of that made-up date.
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('../src/stores/useHostClockStore', () => ({
  hostToday: () => '2026-12-13',
  hostNow: () => new Date('2026-12-13T10:00:00'),
}));
const { unknownBirthDateText } = require('../src/lib/birthDate');

global.IS_REACT_ACT_ENVIRONMENT = true;

describe('unknownBirthDateText', () => {
  test('an estimated date shows the age instead', () => {
    expect(unknownBirthDateText('1981-01-01', true)).toBe('Age\u00a045, DOB\u00a0unknown');
    expect(unknownBirthDateText('1981-01-01', true, 44)).toBe('Age\u00a044, DOB\u00a0unknown');
  });

  test('a real date, or none, is left to the caller', () => {
    expect(unknownBirthDateText('1981-01-01', false)).toBeNull();
    expect(unknownBirthDateText('1981-01-01', undefined)).toBeNull();
    expect(unknownBirthDateText('', true)).toBeNull();
    expect(unknownBirthDateText(null, true)).toBeNull();
  });
});

describe('station summary', () => {
  const details = { current: null };
  jest.mock('../src/lib/api/visit/getVitals', () => ({ getVitals: () => Promise.resolve(null) }));
  jest.mock('../src/lib/api/patients/getPatient', () => ({ getPatient: () => Promise.resolve(details.current) }));
  const RegistrationSummary = require('../src/components/shared/RegistrationSummary').default;

  const render = async (patient) => {
    details.current = patient;
    let tree;
    await act(async () => { tree = create(React.createElement(RegistrationSummary, { patient: { patient_id: 1, visit_id: 1 } })); });
    return JSON.stringify(tree.toJSON());
  };

  test('shows "Age 45, DOB unknown" for an estimated date, never the 1 January', async () => {
    const text = await render({ id: 1, date_of_birth: '1981-01-01', date_of_birth_estimated: true });
    expect(text).toContain('Age\u00a045, DOB\u00a0unknown');
    expect(text).not.toContain('1981');
  });

  test('shows a real date as before', async () => {
    expect(await render({ id: 1, date_of_birth: '1981-01-01', date_of_birth_estimated: false })).toContain('1981-01-01');
  });
});

describe('referral letter', () => {
  const { referralDocumentHtml } = require('../src/components/doctors-consultation/ReferralDocument');
  const referral = { referralDate: '2026-12-13', referralType: ['Optician'], illness: '', duration: '', reason: 'Glasses',
    signature: null, signerName: null, signerId: null, signedAt: null, doctorName: null };

  test('puts "Age 45, DOB unknown" in the date of birth box', () => {
    const html = referralDocumentHtml(referral, { id: 1, face_id: null, lastUpdated: '', english_name: 'Sok',
      date_of_birth: '1981-01-01', date_of_birth_estimated: true }, 1);
    expect(html).toContain('Age\u00a045, DOB\u00a0unknown');
    expect(html).not.toContain('1981-01-01');
  });
});
