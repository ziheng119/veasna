// "Finished" on the Patient List (components/patient-list/ReturnToScreeningButton.tsx): a patient
// finished or discharged today is brought back into screening at a station they went to.
const React = require('react');
const { act, create } = require('react-test-renderer');
const push = jest.fn();
let account = { token: 't', role: 'user', permissions: ['view_today', 'edit_today'] };
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('../src/stores/useUserStore', () => ({ useUserStore: selector => selector({ user: account }) }));
jest.mock('../src/lib/api/queue/reopenVisit', () => ({
  reopenVisit: jest.fn(async (visitId, station) => ({ visit_id: visitId, current_station: station, stations: ['triage', station] })),
}));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../src/components/ui/button', () => ({ Button: props => require('react').createElement('button', props) }));
// The pop-up renders in place (no portal) so it can be read and clicked.
jest.mock('../src/components/ui/dialog', () => {
  const { createElement } = require('react');
  const part = name => ({ children }) => createElement('div', { 'data-dialog': name }, children);
  return {
    Dialog: ({ open, children }) => (open ? createElement('div', { role: 'dialog' }, children) : null),
    DialogContent: part('content'), DialogHeader: part('header'), DialogFooter: part('footer'),
    DialogTitle: part('title'), DialogDescription: part('description'),
  };
});
const toast = require('react-hot-toast').default;
const { reopenVisit } = require('../src/lib/api/queue/reopenVisit');
const ReturnToScreeningButton = require('../src/components/patient-list/ReturnToScreeningButton').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const text = node => node.children.flatMap(child => (typeof child === 'string' ? [child] : text(child))).join('');
const dara = {
  id: 5, english_name: 'Sok Dara', date_of_birth: '2000-01-01',
  finished_visit_id: 41, finished_station: 'consultation', finished_stations: ['triage', 'consultation'],
};
let renderer, onChanged;
const render = async (patient = dara) => {
  onChanged = jest.fn(async () => {});
  await act(async () => { renderer = create(React.createElement(ReturnToScreeningButton, { patient, onChanged })); });
};
const badge = () => renderer.root.find(node => node.type === 'button' && text(node) === 'Finished');
const radios = () => renderer.root.findAll(node => node.type === 'button' && node.props.role === 'radio');
const confirmButton = () => renderer.root.findByProps({ 'data-dialog': 'footer' }).findAllByType('button')[1];
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  renderer = null;
  account = { token: 't', role: 'user', permissions: ['view_today', 'edit_today'] };
  jest.clearAllMocks();
});

test('Finished opens a pop-up listing their stations, with the station where they left picked', async () => {
  await render();
  expect(renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
  await act(async () => badge().props.onClick());
  expect(text(renderer.root.findByProps({ role: 'dialog' }))).toMatch(/Bring Sok Dara back into screening\?/);
  expect(radios().map(node => [text(node), node.props['aria-checked']])).toEqual([
    ['Triage', false], ['ConsultWhere they left', true],
  ]);
  expect(text(confirmButton())).toBe('Bring back to Consult');
});

test('bringing them back to another station reopens the visit there and opens that station', async () => {
  await render();
  await act(async () => badge().props.onClick());
  await act(async () => radios()[0].props.onClick());
  await act(async () => confirmButton().props.onClick());
  expect(reopenVisit).toHaveBeenCalledWith(41, 'triage', 't');
  expect(toast.success).toHaveBeenCalledWith('Sok Dara is back in screening at Triage.', expect.anything());
  expect(onChanged).toHaveBeenCalled();
  expect(push).toHaveBeenCalledWith(expect.stringMatching(/visit.*41|41/));
  expect(renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(0);
});

test('a refusal from the server is shown and the pop-up stays open', async () => {
  reopenVisit.mockRejectedValueOnce(new Error("Only today's visits can be brought back into screening."));
  await render();
  await act(async () => badge().props.onClick());
  await act(async () => confirmButton().props.onClick());
  expect(toast.error).toHaveBeenCalledWith("Only today's visits can be brought back into screening.");
  expect(push).not.toHaveBeenCalled();
  expect(renderer.root.findAllByProps({ role: 'dialog' })).toHaveLength(1);
});

test('an account without "Edit today\'s queue" sees Finished but cannot press it', async () => {
  account = { token: 't', role: 'user', permissions: ['view_today'] };
  await render();
  expect(badge().props.disabled).toBe(true);
});
