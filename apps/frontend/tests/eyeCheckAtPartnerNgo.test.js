// The eye check is at Partner NGO: Triage only asks about the eyes ("Suspected eye problems", which
// ticks Partner NGO under Next stations, and notes), and Partner NGO's Notes start with Triage's notes.
const React = require('react');
const { act, create } = require('react-test-renderer');

jest.mock('../src/components/ui/button', () => ({ Button: ({ children, ...props }) => React.createElement('button', props, children) }));
jest.mock('../src/components/ui/label', () => ({ Label: ({ children, htmlFor }) => React.createElement('label', { htmlFor }, children) }));
jest.mock('../src/components/ui/textarea', () => ({ Textarea: (props) => React.createElement('textarea', props) }));
jest.mock('../src/components/ui/checkbox', () => ({
  Checkbox: ({ id, checked, disabled, onCheckedChange }) => React.createElement('input', { type: 'checkbox', id, checked, disabled, onChange: (e) => onCheckedChange(e.target.checked) }),
}));
jest.mock('../src/components/ui/tabs', () => {
  const pass = ({ children }) => React.createElement('div', null, children);
  return { Tabs: pass, TabsList: pass, TabsTrigger: pass, TabsContent: pass };
});
jest.mock('../src/components/ui/select', () => {
  const pass = ({ children }) => React.createElement('div', null, children);
  return { Select: pass, SelectContent: pass, SelectItem: pass, SelectTrigger: pass, SelectValue: () => null };
});
jest.mock('../src/components/shared/SnellenInput', () => ({ __esModule: true, default: () => React.createElement('select', { 'data-snellen': true }) }));
jest.mock('../src/components/shared/SavedRecordFields', () => ({ __esModule: true, default: ({ children }) => React.createElement('div', null, children) }));
jest.mock('../src/components/shared/StationForm', () => ({ __esModule: true, default: ({ children, footer }) => React.createElement('form', null, children, footer) }));
jest.mock('../src/components/shared/SaveButton', () => ({ __esModule: true, default: () => null }));
jest.mock('../src/components/shared/StationFlow', () => ({
  SaveAndNextButton: () => null, StationDonePrompt: () => null, useLeaveCheck: () => {}, useSaveBeforeNext: () => {},
}));
jest.mock('../src/components/shared/LiveRecord', () => ({ LiveRecordNotice: () => null, useLiveRecord: () => ({}) }));
const confirm = jest.fn(async () => true);
jest.mock('../src/hooks/useConfirm', () => ({ useConfirm: () => ({ confirm, dialog: null }) }));
jest.mock('../src/hooks/useSavedRecordAccess', () => ({
  useSavedRecordAccess: () => ({ editable: true, saved: false, markSaved: () => {}, savedVersion: '1' }),
}));
jest.mock('../src/stores/useUserStore', () => {
  const state = { user: { token: 't', role: 'admin' } };
  const useUserStore = (select) => select(state);
  useUserStore.getState = () => state;
  return { useUserStore };
});
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn(), promise: (p) => p, dismiss: jest.fn() } }));
jest.mock('../src/lib/api/triage/triageService', () => ({
  getTriageRecord: jest.fn(async () => null),
  saveVisualAcuity: jest.fn(async () => ({})),
  savePresentingComplaint: jest.fn(async () => ({})),
  saveMedicalHistory: jest.fn(async () => ({})),
}));
jest.mock('../src/lib/api/visit/seva/getSeva', () => ({ getSeva: jest.fn(async () => null) }));
jest.mock('../src/lib/api/visit/seva/postSeva', () => ({ postSeva: jest.fn(async () => ({})) }));
jest.mock('../src/lib/api/queue/stations', () => ({ setStationNeeded: jest.fn() }));

const triage = require('../src/lib/api/triage/triageService');
const { getSeva } = require('../src/lib/api/visit/seva/getSeva');
const { TriageTabs } = require('../src/components/triage/TriageTabs');
const SevaNotesContainer = require('../src/components/seva/SevaNotesContainer').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const patient = { patient_id: 3, visit_id: 7, english_name: 'Dara', stations: [{ station: 'triage', completed: false }] };
const text = (node) => (typeof node === 'string' ? node : (node.children || []).map(text).join(''));
const checkbox = (root, id) => root.find((node) => node.type === 'input' && node.props.id === id);

async function render(component, props) {
  let renderer;
  await act(async () => { renderer = create(React.createElement(component, props)); });
  return renderer;
}

// react-test-renderer's deprecation notice, as in the other render tests.
let log;
beforeEach(() => { jest.clearAllMocks(); log = jest.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => log.mockRestore());

describe('Triage Visual Acuity', () => {
  const props = { patient, visit_id: 7, patient_id: 3, stations: patient.stations };

  test('takes no readings: one "Suspected eye problems" box, its note, and Notes', async () => {
    const renderer = await render(TriageTabs, props);
    const root = renderer.root;
    expect(root.findAll((node) => node.props['data-snellen'])).toHaveLength(0);
    expect(root.findAll((node) => node.type === 'input' && /cataract|myopia|optician/.test(node.props.id ?? ''))).toHaveLength(0);
    expect(text(root)).toContain('Suspected eye problems');
    expect(text(root)).toContain('Patients with suspected eye problems will be sent to Partner NGO: CARIS Foundation to check their eyes.');
    expect(root.find((node) => node.type === 'textarea' && node.props.id === 'triage-visualAcuity-notes')).toBeTruthy();
    act(() => renderer.unmount());
  });

  test('ticking it ticks Partner NGO under Next stations; unticking it takes Partner NGO off', async () => {
    const renderer = await render(TriageTabs, props);
    const root = renderer.root;
    expect(checkbox(root, 'triage-next-seva').props.checked).toBe(false);
    await act(async () => checkbox(root, 'suspected-eye-problems').props.onChange({ target: { checked: true } }));
    expect(checkbox(root, 'triage-next-seva').props.checked).toBe(true);
    await act(async () => checkbox(root, 'suspected-eye-problems').props.onChange({ target: { checked: false } }));
    expect(checkbox(root, 'triage-next-seva').props.checked).toBe(false);
    act(() => renderer.unmount());
  });

  test('unticking keeps Partner NGO when it was already on the route', async () => {
    const stations = [{ station: 'triage', completed: false }, { station: 'seva', completed: false }];
    const renderer = await render(TriageTabs, { ...props, stations });
    const root = renderer.root;
    await act(async () => checkbox(root, 'suspected-eye-problems').props.onChange({ target: { checked: true } }));
    await act(async () => checkbox(root, 'suspected-eye-problems').props.onChange({ target: { checked: false } }));
    expect(checkbox(root, 'triage-next-seva').props.checked).toBe(true);
    act(() => renderer.unmount());
  });

  test('saves the tick and notes only, and saves empty without asking', async () => {
    const renderer = await render(TriageTabs, props);
    const root = renderer.root;
    const saveButton = () => root.find((node) => node.type === 'button' && text(node).includes('Save, next: Complaints'));
    await act(async () => saveButton().props.onClick());
    expect(confirm).not.toHaveBeenCalled();
    expect(triage.saveVisualAcuity).toHaveBeenLastCalledWith({ suspected_eye_problems: false, notes: '', visit_id: 7 });

    await act(async () => checkbox(root, 'suspected-eye-problems').props.onChange({ target: { checked: true } }));
    await act(async () => saveButton().props.onClick());
    expect(triage.saveVisualAcuity).toHaveBeenLastCalledWith({ suspected_eye_problems: true, notes: '', visit_id: 7 });
    act(() => renderer.unmount());
  });

  test('Triage can finish with Visual Acuity left empty: only Complaints and History are asked for', async () => {
    const renderer = await render(TriageTabs, props);
    expect(text(renderer.root)).toContain('Still to fill in: Presenting Complaints and Medical History');
    act(() => renderer.unmount());
  });
});

describe('Partner NGO notes', () => {
  const notesBox = (root) => root.findAll((node) => node.type === 'textarea')[0];

  test("a new record's Notes start with what Triage wrote about the eyes", async () => {
    triage.getTriageRecord.mockResolvedValueOnce({ notes: ' Blurry left eye for 2 weeks ', suspected_eye_problems: true });
    const renderer = await render(SevaNotesContainer, { patient });
    expect(triage.getTriageRecord).toHaveBeenCalledWith('visual-acuity', 3, 7);
    expect(notesBox(renderer.root).props.value).toBe('Blurry left eye for 2 weeks');
    act(() => renderer.unmount());
  });

  test('a saved record keeps its own notes', async () => {
    getSeva.mockResolvedValueOnce({ notes: 'Checked: early cataract', diagnosis: 'Cataract', referral: '', referOptician: false });
    const renderer = await render(SevaNotesContainer, { patient });
    expect(triage.getTriageRecord).not.toHaveBeenCalled();
    expect(notesBox(renderer.root).props.value).toBe('Checked: early cataract');
    act(() => renderer.unmount());
  });

  test('takes the eye readings, and "Suspected myopia" offers "Send to optician"', async () => {
    const renderer = await render(SevaNotesContainer, { patient });
    const root = renderer.root;
    expect(root.findAll((node) => node.props['data-snellen'])).toHaveLength(6);
    expect(root.findAll((node) => node.type === 'input' && node.props.id === 'seva-refer-optician')).toHaveLength(0);
    await act(async () => checkbox(root, 'seva-suspected-myopia').props.onChange({ target: { checked: true } }));
    expect(checkbox(root, 'seva-refer-optician').props.checked).toBe(false);
    act(() => renderer.unmount());
  });
});
