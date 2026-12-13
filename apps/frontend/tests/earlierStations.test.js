// What the other stations saved this visit, read-only, on each station page
// (components/shared/EarlierStations.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
const SUMMARY = {
  consultation: { notes: 'Low back pain, 2 months.', condition_categories: ['msk'], doctor_names: ['Dr Lim Huai Yang', 'Dr Nadia Wong'] },
  referral: { referral_type: 'Preah Ang Duong Hospital', referral_date: '2026-12-16', illness: 'Back pain', duration: '2 months', reason: 'Needs an X-ray', doctor_name: null },
  physiotherapy: { notes: 'Stretches given', painpoints: 2 },
  dental: null,
  seva: { left_without_pinhole: '20/40', right_without_pinhole: null, left_with_pinhole: null, right_with_pinhole: null,
    left_with_glasses: null, right_with_glasses: null, diagnosis: 'Myopia', referral: null, date_of_referral: null, refer_optician: true, notes: '' },
  prescriptions: [{ drug_name: 'Paracetamol 500mg', quantity: 20, unit: 'pills', instructions: '2 tablets 3 times a day', status: 'pending' }],
};
jest.mock('../src/lib/api/visit/getVisitSummary', () => ({ getVisitSummary: jest.fn() }));
jest.mock('../src/stores/useFormOptionsStore', () => ({
  useFormOptions: key => (key === 'consultation_conditions' ? [{ id: 'msk', label: 'Musculoskeletal issues' }] : []),
}));
const { getVisitSummary } = require('../src/lib/api/visit/getVisitSummary');
const EarlierStations = require('../src/components/shared/EarlierStations').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const text = node => (typeof node === 'string' ? node : node.children.map(text).join(' '));
let renderer, log;
const render = async (station, summary = SUMMARY) => {
  getVisitSummary.mockResolvedValue(summary);
  await act(async () => { renderer = create(React.createElement(EarlierStations, { patient: { visit_id: 7, patient_id: 1 }, station })); });
};
const parts = () => renderer.root.findAllByType('details').slice(1);
beforeEach(() => { log = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); log.mockRestore(); });

test('on Physiotherapy: Consult (open), Partner NGO and Pharmacy, as text; not Physiotherapy itself', async () => {
  await render('physiotherapy');
  const all = text(renderer.root);
  expect(parts().map(p => text(p.findByType('summary')).trim())).toEqual(['Consult', 'Partner NGO: CARIS Foundation', 'Pharmacy'].map(s => expect.stringContaining(s)));
  expect(parts()[0].props.open).toBe(true);
  expect(parts()[1].props.open).toBeUndefined();
  expect(all).toContain('Dr Lim Huai Yang, Dr Nadia Wong');
  expect(all).toContain('Low back pain, 2 months.');
  expect(all).toContain('Musculoskeletal issues');
  expect(all).toContain('Preah Ang Duong Hospital on 16 December 2026');
  expect(all).toContain('L 20/40 · R –');
  expect(all).toContain('Paracetamol 500mg, 20 pills: 2 tablets 3 times a day (not given yet)');
  expect(all).not.toContain('Stretches given');
  // Text only: nothing to type into.
  expect(renderer.root.findAll(n => ['input', 'textarea', 'select'].includes(n.type))).toHaveLength(0);
});

test('on Consult: its own notes, referral and prescriptions are left out', async () => {
  await render('consultation');
  const all = text(renderer.root);
  expect(all).toContain('Stretches given');
  expect(all).toContain('2 points marked');
  expect(all).not.toContain('Low back pain');
  expect(all).not.toContain('Paracetamol');
});

test('nothing saved elsewhere says so', async () => {
  await render('dental', { consultation: null, referral: null, physiotherapy: null, dental: { notes: 'x', referral_needed: false }, seva: null, prescriptions: [] });
  expect(text(renderer.root)).toContain('No other station has saved anything for this visit yet.');
});
