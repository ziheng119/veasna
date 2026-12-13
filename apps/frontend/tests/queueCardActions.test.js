// Queue cards for a non-admin user: moving patients needs "Edit today's queue" (a default), a suspected TB patient's
// card stays red when selected and offers Clear TB only at Consult (with an in-app confirmation),
// and Home cards open the patient's station.
const React = require('react');
const { act, create } = require('react-test-renderer');
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn(), push }), usePathname: () => '/doctors-consultation', useSearchParams: () => new URLSearchParams() }));
jest.mock('../src/stores/useUserStore', () => {
  const { create } = require('zustand'); return { useUserStore: create(() => ({ user: { id: 2, role: 'user', token: 't' } })) };
});
jest.mock('../src/components/shared/PageCard', () => ({ PageCard: ({ action, headerExtra, children }) => React.createElement('section', null, action, headerExtra, children) }));
jest.mock('../src/components/ui/badge', () => ({ Badge: ({ children }) => React.createElement('span', null, children) }));
jest.mock('../src/components/ui/button', () => ({ Button: props => React.createElement('button', props) }));
jest.mock('../src/components/ui/input', () => ({ Input: props => React.createElement('input', props) }));
const refresh = jest.fn();
let stationPatients = [];
jest.mock('../src/hooks/useLiveList', () => ({ useLiveList: () => ({ data: stationPatients, refresh }) }));
jest.mock('../src/components/shared/EditStationsDialog', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/lib/api/tb/tb', () => ({ setTbFlag: jest.fn(async () => ({ flagged: false, status: 'cleared', current_station: 'consultation' })) }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
// The dialog renders in place (no portal) so the confirmation can be clicked.
jest.mock('../src/components/ui/dialog', () => {
  const { createElement } = require('react');
  const part = name => ({ children }) => createElement('div', { 'data-dialog': name }, children);
  return {
    Dialog: ({ open, children }) => (open ? createElement('div', { role: 'dialog' }, children) : null),
    DialogContent: part('content'), DialogHeader: part('header'), DialogFooter: part('footer'),
    DialogTitle: part('title'), DialogDescription: part('description'),
  };
});
const { setTbFlag } = require('../src/lib/api/tb/tb');
const QueuePatientPicker = require('../src/components/shared/QueuePatientPicker').default;
const { PatientQueue } = require('../src/components/home/PatientQueue');
global.IS_REACT_ACT_ENVIRONMENT = true;

const tbPatient = {
  visit_id: 5, queue_no: '7', english_name: 'Dara', timestamp: '08:00 AM', tb_flagged: true, tb_status: 'suspected',
  stations: [{ station: 'consultation', completed: false }, { station: 'triage', completed: false }],
};
const label = node => node.children.flatMap(child => (typeof child === 'string' ? [child] : label(child))).join('');
// Finds a button by its text in a renderer or in part of the tree (e.g. the dialog).
const button = (within, text) => (within.root ?? within).findAllByType('button').find(node => label(node).includes(text));

let renderer;
const dialog = () => renderer.root.findAll(node => node.props.role === 'dialog')[0];
beforeEach(() => { global.window = Object.assign(new EventTarget(), { confirm: jest.fn(() => true) }); });
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  renderer = null; delete global.window; jest.clearAllMocks();
});

test('a user can use Next, Send to and Discharge on a station queue card', async () => {
  stationPatients = [{ ...tbPatient, tb_flagged: false, tb_status: null }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  for (const text of ['Next', 'Send to', 'Discharge']) expect(button(renderer, text).props.disabled).toBeFalsy();
  expect(button(renderer, 'Clear TB')).toBeUndefined();
});

test("without 'Edit today's queue' the queue is view-only: Next, Send to and Discharge are not shown", async () => {
  const { useUserStore } = require('../src/stores/useUserStore');
  useUserStore.setState({ user: { id: 2, role: 'user', token: 't', permissions: ['view_today'] } });
  try {
    stationPatients = [{ ...tbPatient, tb_flagged: false, tb_status: null }];
    await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
    const actions = renderer.root.findAllByType('button').filter(node =>
      /^Done here|^Discharge/.test(node.props.title ?? '') || /^Send to another station/.test(node.props['aria-label'] ?? ''));
    expect(actions).toHaveLength(0);
    // Still listed, so the patient can be opened.
    expect(renderer.root.findAll(node => node.props['data-visit-id'] === 5)).toHaveLength(1);
  } finally {
    useUserStore.setState({ user: { id: 2, role: 'user', token: 't' } });
  }
});

test.each([['suspected', true], ['tb_likely', true], ['cleared', false]])('a TB patient (%s) can be discharged once done; Send to is locked only while flagged', async (status, locked) => {
  stationPatients = [{ ...tbPatient, tb_status: status, tb_flagged: status !== 'cleared', station_done: true, stations: [{ station: 'consultation', completed: false }] }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  expect(Boolean(button(renderer, 'Send to').props.disabled)).toBe(locked);
  expect(button(renderer, 'Discharge').props.disabled).toBeFalsy();
});

test('at the last station Finish is disabled, and Discharge waits until the station is done', async () => {
  stationPatients = [{ ...tbPatient, tb_status: null, tb_flagged: false, station_done: false, stations: [{ station: 'consultation', completed: false }] }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  expect(button(renderer, 'Finish').props.disabled).toBe(true);
  expect(button(renderer, 'Discharge').props.disabled).toBe(true);
  stationPatients = [{ ...stationPatients[0], station_done: true }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  expect(button(renderer, 'Finish').props.disabled).toBe(true);
  expect(button(renderer, 'Discharge').props.disabled).toBeFalsy();
});

test('a selected TB card is highlighted in red only, not with the blue selection', async () => {
  stationPatients = [tbPatient, { ...tbPatient, visit_id: 6, queue_no: '8', tb_flagged: false, tb_status: null }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn(), selectedVisitId: 5 })); });
  const card = id => renderer.root.find(node => node.type === 'div' && node.props['data-visit-id'] === id).props.className;
  expect(card(5)).toMatch(/ring-tb-line/);
  expect(card(5)).not.toMatch(/primary/);
  // Unselected TB cards still change on hover, like other cards.
  await act(async () => renderer.update(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn(), selectedVisitId: 6 })));
  expect(card(5)).toMatch(/hover:bg-tb-tint/);
  expect(card(5)).not.toMatch(/ring/);
  expect(card(6)).toMatch(/border-primary bg-primary\/10/);
});

test('a user can clear a TB flag at Consult after confirming in the pop-up; the patient stays selected', async () => {
  stationPatients = [tbPatient];
  const onSelectPatient = jest.fn();
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient, selectedVisitId: 5 })); });
  expect(dialog()).toBeUndefined();
  await act(async () => button(renderer, 'Clear TB').props.onClick());
  expect(label(dialog())).toMatch(/Clear the TB flag for Dara\?.*number 7/);
  expect(setTbFlag).not.toHaveBeenCalled();
  await act(async () => button(dialog(), 'Clear TB flag').props.onClick());
  expect(window.confirm).not.toHaveBeenCalled();
  expect(setTbFlag).toHaveBeenCalledWith(5, { flagged: false }, 't');
  expect(dialog()).toBeUndefined();
  expect(onSelectPatient).toHaveBeenCalledWith(expect.objectContaining({ visit_id: 5, tb_flagged: false }));
  expect(refresh).toHaveBeenCalled();
});

test('nothing is cleared when the pop-up is cancelled', async () => {
  stationPatients = [tbPatient];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  await act(async () => button(renderer, 'Clear TB').props.onClick());
  await act(async () => button(dialog(), 'Cancel').props.onClick());
  expect(dialog()).toBeUndefined();
  expect(setTbFlag).not.toHaveBeenCalled();
});

test.each(['triage', 'seva', 'physiotherapy'])('there is no Clear TB button in the %s queue', async station => {
  stationPatients = [{ ...tbPatient, stations: [{ station, completed: false }] }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station, onSelectPatient: jest.fn() })); });
  expect(button(renderer, 'Clear TB')).toBeUndefined();
});

test('clicking a Home queue card opens the patient at their station; Discharge does not', async () => {
  global.localStorage = { getItem: () => null, setItem: () => {} };
  const onRemovePatient = jest.fn();
  const patients = [{ ...tbPatient, tb_flagged: false, tb_status: null, current_station: 'seva' }];
  try {
    await act(async () => { renderer = create(React.createElement(PatientQueue, { patients, onRemovePatient })); });
    const card = renderer.root.find(node => node.type === 'div' && node.props['data-visit-id'] === 5);
    card.props.onClick({ target: { closest: () => null } });
    expect(push).toHaveBeenCalledWith('/seva?visit=5');
    button(renderer, 'Dara').props.onClick();
    expect(push).toHaveBeenCalledTimes(2);

    push.mockClear();
    const discharge = renderer.root.findAllByType('button').find(node => node.props.title === 'Discharge patient');
    card.props.onClick({ target: { closest: () => discharge } });
    // Discharging asks first, in the custom pop-up.
    let pending;
    await act(async () => { pending = discharge.props.onClick(); });
    expect(onRemovePatient).not.toHaveBeenCalled();
    const dialog = renderer.root.find(node => node.props.role === 'dialog');
    expect(label(dialog)).toContain("leave today's queue");
    await act(async () => { button(dialog, 'Discharge').props.onClick(); await pending; });
    expect(push).not.toHaveBeenCalled();
    expect(onRemovePatient).toHaveBeenCalledWith(5);
  } finally {
    delete global.localStorage;
  }
});

test('the Home queue card lets a user discharge a TB patient, but not clear TB', async () => {
  global.localStorage = { getItem: () => null, setItem: () => {} };
  try {
    await act(async () => { renderer = create(React.createElement(PatientQueue, { patients: [tbPatient], onRemovePatient: jest.fn() })); });
    expect(renderer.root.findAllByType('button').find(node => node.props.title === 'Discharge patient').props.disabled).toBeFalsy();
    expect(button(renderer, 'Clear TB')).toBeUndefined();
  } finally {
    delete global.localStorage;
  }
});

test('a patient done at this station is marked "Done here" on their card', async () => {
  stationPatients = [{ ...tbPatient, tb_flagged: false, tb_status: null, station_done: true }, { ...tbPatient, visit_id: 6, tb_flagged: false, tb_status: null }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  const card = id => label(renderer.root.find(node => node.type === 'div' && node.props['data-visit-id'] === id));
  expect(card(5)).toMatch(/Done here/);
  expect(card(6)).not.toMatch(/Done here/);
});

test('with a patient open the station queue stays open until << folds it (sort order and count only, nothing to press)', async () => {
  stationPatients = [{ ...tbPatient, tb_flagged: false, tb_status: null }];
  const props = { station: 'consultation', onSelectPatient: jest.fn() };
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, props)); });
  const folded = () => renderer.root.findAll(node => node.type === 'div' && node.props.inert === true).length > 0;
  const toggle = () => renderer.root.findAll(node => node.type === 'button' && /queue$/.test(node.props['aria-label'] ?? ''))[0];
  expect(folded()).toBe(false);
  expect(toggle()).toBeUndefined();
  // Opening a patient leaves the queue open, so the names stay readable.
  await act(async () => renderer.update(React.createElement(QueuePatientPicker, { ...props, selectedVisitId: 5 })));
  expect(folded()).toBe(false);
  expect(toggle().props['aria-label']).toBe('Fold queue');
  await act(async () => toggle().props.onClick());
  expect(folded()).toBe(true);
  expect(toggle().props['aria-label']).toBe('Show queue');
  // Folded, the strip still says how it is sorted and how many are waiting: not the open patient.
  expect(label(renderer.root)).toMatch(/By (queue number|arrival time)/);
  expect(label(renderer.root)).toContain('0 waiting');
  // The choice is kept when another patient is opened.
  await act(async () => renderer.update(React.createElement(QueuePatientPicker, { ...props, selectedVisitId: 6 })));
  expect(folded()).toBe(true);
  await act(async () => toggle().props.onClick());
  expect(folded()).toBe(false);
  await act(async () => renderer.update(React.createElement(QueuePatientPicker, { ...props, selectedVisitId: 5 })));
  expect(folded()).toBe(false);
  // The station queue has the same Group families switch as Registration.
  expect(renderer.root.findAll(node => node.props.role === 'switch')).toHaveLength(1);
});

test('a family member only going along here is marked so; Next is off, Send to and Discharge stay', async () => {
  stationPatients = [{ ...tbPatient, tb_flagged: false, tb_status: null, family: 'A', with_family: true,
    stations: [{ station: 'triage', completed: true }, { station: 'seva', completed: false }] }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'consultation', onSelectPatient: jest.fn() })); });
  expect(label(renderer.root)).toMatch(/Accompanying family member/);
  // Their own next station is still shown.
  expect(label(renderer.root)).toMatch(/Next: Partner NGO: CARIS Foundation/);
  const next = renderer.root.findAllByType('button').find(node => label(node) === 'Next');
  expect(next.props.disabled).toBe(true);
  for (const text of ['Send to', 'Discharge']) expect(button(renderer, text).props.disabled).toBeFalsy();
});

test('family members only going along are not counted as waiting', async () => {
  const base = { ...tbPatient, tb_flagged: false, tb_status: null, family: 'A' };
  stationPatients = [{ ...base, visit_id: 1 }, { ...base, visit_id: 2, with_family: true }, { ...base, visit_id: 3, with_family: true }];
  await act(async () => { renderer = create(React.createElement(QueuePatientPicker, { station: 'dental', onSelectPatient: jest.fn() })); });
  expect(label(renderer.root)).toMatch(/1 waiting/);
});
