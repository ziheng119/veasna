// Queue cards show a patient open on a station page on any device (hooks/useOpenPatients.ts,
// components/shared/BeingSeenBadge.tsx; the host's side is apps/backend/realtime.js).
const React = require('react');
const { act, create } = require('react-test-renderer');
const { useRealtimeStore } = require('../src/stores/useRealtimeStore');
const { useConsultDoctorStore } = require('../src/stores/useConsultDoctorStore');
const { hostToday } = require('../src/stores/useHostClockStore');
const { useReportOpenPatient } = require('../src/hooks/useOpenPatients');
const BeingSeenBadge = require('../src/components/shared/BeingSeenBadge').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const text = node => (typeof node === 'string' ? node : (node.children || []).map(text).join(''));
let log;
beforeEach(() => { log = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => log.mockRestore());

test('the badge names the doctor at Consult, says "Being seen" elsewhere, and where when asked', async () => {
  const render = async props => { let r; await act(async () => { r = create(React.createElement(BeingSeenBadge, props)); }); return r; };
  expect((await render({ open: [] })).toJSON()).toBeNull();
  expect(text((await render({ open: [{ visitId: 1, station: 'consultation', doctor: 'Dr Lim Huai Yang' }] })).toJSON())).toBe('With Dr Lim Huai Yang');
  expect(text((await render({ open: [{ visitId: 1, station: 'dental', doctor: null }] })).toJSON())).toBe('Being seen');
  expect(text((await render({ open: [{ visitId: 1, station: 'dental', doctor: null }], showStation: true })).toJSON())).toBe('Being seen at Dental');
});

test('a station page reports its open patient, with the doctor\'s name at Consult, and clears it on close', async () => {
  useConsultDoctorStore.setState({ doctor: 'Dr Lim Huai Yang', day: hostToday() });
  function Page({ station, visitId }) { useReportOpenPatient(station, visitId); return null; }
  let renderer;
  await act(async () => { renderer = create(React.createElement(Page, { station: 'consultation', visitId: 5 })); });
  expect(useRealtimeStore.getState().myOpenPatient).toEqual({ visitId: 5, station: 'consultation', doctor: 'Dr Lim Huai Yang' });
  await act(async () => renderer.update(React.createElement(Page, { station: 'dental', visitId: 6 })));
  expect(useRealtimeStore.getState().myOpenPatient).toEqual({ visitId: 6, station: 'dental', doctor: null });
  await act(async () => renderer.update(React.createElement(Page, { station: 'dental', visitId: null })));
  expect(useRealtimeStore.getState().myOpenPatient).toBeNull();
  await act(async () => renderer.update(React.createElement(Page, { station: 'dental', visitId: 7 })));
  await act(async () => renderer.unmount());
  expect(useRealtimeStore.getState().myOpenPatient).toBeNull();
});
