jest.mock('../src/stores/useUserStore', () => ({ useUserStore: selector => selector({ user: { role: 'admin' } }) }));
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('../src/lib/api/patients/getPatient', () => ({ getPatient: jest.fn().mockResolvedValue({ id: 1, english_name: 'Patient' }) }));
jest.mock('../src/lib/api/visit/doctors-consultation/getConsultation', () => ({ getConsultation: jest.fn() }));
jest.mock('../src/lib/api/visit/doctors-consultation/postConsultation', () => ({ postConsultation: jest.fn().mockResolvedValue({}) }));
jest.mock('../src/components/shared/read-only/patient-container/referral/ReferralPopUp', () => ({
  __esModule: true, default: props => props.showPopUp ? React.createElement('referral-editor', props) : null,
}));
// Dialogs render in place (the real one uses a portal, which the test renderer doesn't show).
jest.mock('../src/components/ui/dialog', () => {
  const React = require('react');
  const pass = ({ children }) => React.createElement('div', null, children);
  return { Dialog: ({ open, children }) => (open ? React.createElement('div', null, children) : null),
    DialogContent: pass, DialogHeader: pass, DialogTitle: pass, DialogDescription: pass, DialogFooter: pass };
});
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
// Tested on their own in consultationPanels.test.js.
jest.mock('../src/components/doctors-consultation/DentalSummary', () => ({ __esModule: true, default: () => null }));
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }), usePathname: () => '/doctors-consultation', useSearchParams: () => new URLSearchParams() }));
jest.mock('../src/components/doctors-consultation/SendToPhysiotherapy', () => ({ __esModule: true, default: () => null }));
const { getConsultation } = require('../src/lib/api/visit/doctors-consultation/getConsultation');
const { postConsultation } = require('../src/lib/api/visit/doctors-consultation/postConsultation');
const { StationFlowProvider } = require('../src/components/shared/StationFlow');
const DoctorsNotesContainer = require('../src/components/doctors-consultation/DoctorsNotesContainer').default;
const { useConsultDoctorStore } = require('../src/stores/useConsultDoctorStore');
const { hostToday } = require('../src/stores/useHostClockStore');
global.IS_REACT_ACT_ENVIRONMENT = true;

// The notes and conditions autosave a moment after the doctor stops typing or ticking.
const autosave = async () => {
  await act(async () => { jest.advanceTimersByTime(1500); });
  await act(async () => {});
};
// The doctor at this laptop chose their name today (asking for it is tested at the end).
beforeEach(() => { jest.useFakeTimers(); useConsultDoctorStore.setState({ doctor: 'Dr Lim Huai Yang', day: hostToday() }); });
afterEach(() => jest.useRealTimers());

test('referral button follows saved record and deletion without losing notes', async () => {
  getConsultation.mockResolvedValue({ notes: 'Existing notes', prescription: 'Existing prescription', requireReferral: false, referral: null });
  postConsultation.mockClear();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  let renderer;
  const text = node => node.children.flatMap(child => (typeof child === 'string' ? [child] : text(child))).join('');
  const button = label => renderer.root.findAllByType('button').find(n => text(n) === label);
  try {
    await act(async () => { renderer = create(React.createElement(DoctorsNotesContainer, { patient: { visit_id: 1, patient_id: 1 } })); });
    expect(button('Create referral')).toBeDefined();
    // Nothing changed yet: nothing is saved.
    await autosave();
    expect(postConsultation).not.toHaveBeenCalled();
    await act(async () => renderer.root.findAllByType('textarea')[0].props.onChange({ target: { value: 'Updated notes' } }));
    await act(async () => button('Create referral').props.onClick());
    const editor = () => renderer.root.findByType('referral-editor');
    await act(async () => { editor().props.onSaved({ referralDate: '2026-10-20', referralType: ['Dentist'] }); editor().props.setShowPopUp(false); });
    expect(button('Edit referral')).toBeDefined();
    await autosave();
    expect(postConsultation).toHaveBeenCalledTimes(1);
    expect(postConsultation).toHaveBeenLastCalledWith(expect.objectContaining({ notes: 'Updated notes', requireReferral: true }), 1, 'Dr Lim Huai Yang');
    // Quiet: no success toast, and the footer says it's saved and what the visit has.
    expect(require('react-hot-toast').default.success).not.toHaveBeenCalled();
    expect(text(renderer.root)).toMatch(/Saved \d/);
    expect(text(renderer.root)).toContain('This visit: Hospital referral');
    await act(async () => button('Edit referral').props.onClick());
    expect(editor().props.retrievedReferral.referralType).toEqual(['Dentist']);
    await act(async () => { editor().props.onDeleted(); editor().props.setShowPopUp(false); });
    expect(button('Create referral')).toBeDefined();
    expect(renderer.root.findAllByType('textarea')[0].props.value).toBe('Updated notes');
    await act(async () => renderer.root.findAllByType('textarea')[0].props.onChange({ target: { value: 'Updated notes again' } }));
    await autosave();
    expect(postConsultation).toHaveBeenLastCalledWith(expect.objectContaining({ notes: 'Updated notes again', requireReferral: false }), 1, 'Dr Lim Huai Yang');
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    log.mockRestore();
  }
});

test('loads and saves condition selections, including an explicit none choice', async () => {
  getConsultation.mockResolvedValue({ notes: 'Existing', prescription: '', referral: null, conditionCategories: ['diabetes'] });
  postConsultation.mockClear();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  let renderer;
  try {
    // In the station's flow, so Save & next shows.
    await act(async () => { renderer = create(React.createElement(StationFlowProvider, { station: 'consultation', onSelectPatient: () => {} },
      React.createElement(DoctorsNotesContainer, {patient:{visit_id:2,patient_id:1}}))); });
    const boxes=()=>renderer.root.findAllByType('input').filter(node=>node.props.type==='checkbox');
    expect(boxes()).toHaveLength(8);
    expect(boxes()[0].props.checked).toBe(true);
    // Green only once saved: blue while a change waits to save.
    const ready=()=>renderer.root.findAll(node=>node.props.variant==='success').length>0;
    expect(ready()).toBe(true);
    await act(async()=>boxes()[1].props.onChange({target:{checked:true}}));
    expect(ready()).toBe(false);
    await autosave();
    expect(ready()).toBe(true);
    expect(postConsultation).toHaveBeenLastCalledWith(expect.objectContaining({conditionCategories:['diabetes','hypertension']}),2, 'Dr Lim Huai Yang');
    await act(async()=>boxes()[7].props.onChange({target:{checked:true}}));
    expect(boxes().slice(0,7).every(node=>!node.props.checked)).toBe(true);
    await autosave();
    expect(postConsultation).toHaveBeenLastCalledWith(expect.objectContaining({conditionCategories:[]}),2, 'Dr Lim Huai Yang');
  } finally {if(renderer) await act(async()=>renderer.unmount());log.mockRestore();}
});

test('says what is still needed to finish, and saves what was typed when another patient is opened first', async () => {
  getConsultation.mockResolvedValue(null);
  postConsultation.mockClear();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const text = node => node.children.flatMap(child => (typeof child === 'string' ? [child] : text(child))).join('');
  let renderer;
  try {
    await act(async () => { renderer = create(React.createElement(DoctorsNotesContainer, { patient: { visit_id: 3, patient_id: 1 } })); });
    expect(text(renderer.root)).toContain('Write notes and tick the conditions addressed (or None) to finish.');
    await act(async () => renderer.root.findAllByType('textarea')[0].props.onChange({ target: { value: 'Headache' } }));
    expect(text(renderer.root)).toContain('Tick the conditions addressed (or None) to finish.');
    // Closed before the pause is up: still saved.
    await act(async () => renderer.unmount());
    renderer = null;
    expect(postConsultation).toHaveBeenLastCalledWith(expect.objectContaining({ notes: 'Headache' }), 3, 'Dr Lim Huai Yang');
  } finally {
    if (renderer) await act(async () => renderer.unmount());
    log.mockRestore();
  }
});

test('the first save of the day asks which doctor this is; Not now leaves the notes unsaved', async () => {
  useConsultDoctorStore.setState({ doctor: 'Dr Old', day: '2000-01-01' }); // chosen on an earlier day
  getConsultation.mockResolvedValue({ notes: '', prescription: '', requireReferral: false, referral: null, doctorNames: ['Dr Nadia Wong'] });
  postConsultation.mockClear();
  postConsultation.mockResolvedValue({ doctor_names: ['Dr Nadia Wong', 'Dr Lim Huai Yang'] });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  let renderer;
  const text = node => node.children.flatMap(child => (typeof child === 'string' ? [child] : text(child))).join('');
  const dialog = () => renderer.root.findAll(n => n.props && typeof n.props.onChoose === 'function' && 'current' in n.props)[0];
  try {
    await act(async () => { renderer = create(React.createElement(DoctorsNotesContainer, { patient: { visit_id: 4, patient_id: 1 } })); });
    expect(text(renderer.root)).toContain('Seen by Dr Nadia Wong');
    expect(text(renderer.root)).toContain('Choose who you are');
    await act(async () => renderer.root.findAllByType('textarea')[0].props.onChange({ target: { value: 'Fever' } }));
    await autosave();
    expect(dialog().props.open).toBe(true);
    // The names to choose from are the referral doctors list: no typing.
    const choices = dialog().findAll(n => n.props && n.props.role === 'radio').map(b => text(b));
    expect(choices).toEqual(expect.arrayContaining(['Dr Lim Huai Yang', 'Dr Nadia Wong']));
    expect(dialog().findAll(n => n.type === 'input')).toHaveLength(0);
    expect(postConsultation).not.toHaveBeenCalled();
    // Not now: nothing is saved, and autosave doesn't ask again for this patient.
    await act(async () => dialog().props.onCancel());
    await autosave();
    expect(dialog().props.open).toBe(false);
    expect(postConsultation).not.toHaveBeenCalled();
    expect(text(renderer.root)).toContain('choose who you are to save');
    // Chosen: kept for today on this laptop, and sent with the notes.
    await act(async () => renderer.root.findAllByType('textarea')[0].props.onChange({ target: { value: 'Fever, 3 days' } }));
    await act(async () => renderer.root.findAllByType('button').find(b => text(b) === 'Choose who you are').props.onClick());
    await act(async () => dialog().findAll(n => n.props && n.props.role === 'radio').find(b => text(b) === 'Dr Lim Huai Yang').props.onClick());
    expect(useConsultDoctorStore.getState()).toMatchObject({ doctor: 'Dr Lim Huai Yang', day: hostToday() });
    await autosave();
    expect(postConsultation).toHaveBeenLastCalledWith(expect.objectContaining({ notes: 'Fever, 3 days' }), 4, 'Dr Lim Huai Yang');
    expect(text(renderer.root)).toContain('Seen by Dr Nadia Wong, Dr Lim Huai Yang');
    expect(text(renderer.root)).toContain('You: Dr Lim Huai Yang (change)');
  } finally {
    await act(async () => renderer?.unmount());
    log.mockRestore();
  }
});
