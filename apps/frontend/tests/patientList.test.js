// Patient List: sorting by column (lib/patientSort.ts, PatientTable.tsx), opening a queued patient
// at their station and a finished one's "Bring back into screening" (PatientTableRow.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
let account = { token: 't', role: 'user' };
jest.mock('../src/stores/useUserStore', () => ({ useUserStore: selector => selector({ user: account }) }));
jest.mock('../src/assets/icons', () => ({ EyeIcon: () => null, TrashIcon: () => null, PersonIcon: () => null }));
jest.mock('../src/components/patient-list/FamilyButton', () => ({ __esModule: true, default: () => null }));
// The Finished badge, standing in for the real one: shows whether its pop-up is open.
jest.mock('../src/components/patient-list/ReturnToScreeningButton', () => {
  const { createElement } = require('react');
  return {
    ...jest.requireActual('../src/components/patient-list/ReturnToScreeningButton'),
    __esModule: true,
    default: ({ open, onOpenChange }) => createElement('button', { 'data-finished': true, 'data-open': open, onClick: () => onOpenChange(true) }, 'Finished'),
  };
});
const { sortPatients, nextPatientSort, describeSort, DEFAULT_PATIENT_SORT } = require('../src/lib/patientSort');
const { PatientTable } = require('../src/components/patient-list/PatientTable');
const { ArrowDown, ArrowUp } = require('lucide-react');
global.IS_REACT_ACT_ENVIRONMENT = true;

const person = (id, english_name, more = {}) => ({ id, english_name, date_of_birth: '2000-01-01', ...more });
const ids = list => list.map(p => p.id);

describe('sorting', () => {
  const list = [
    person(1, 'bob', { date_of_birth: '1990-05-01', phone_number: '012 9', current_station: 'dental', queue_visit_id: 11 }),
    person(2, 'Ann', { date_of_birth: '2010-01-01', phone_number: '', last_visit_date: '2026-11-01' }),
    person(3, 'Chan 10', { date_of_birth: '1980-01-01', phone_number: '012 10', current_station: 'triage', queue_visit_id: 12, last_visit_date: '2026-10-01' }),
    person(4, 'Chan 9', { date_of_birth: '2000-01-01' }),
  ];

  test('the default is Last Seen, most recent first; patients never seen come last', () => {
    expect(DEFAULT_PATIENT_SORT).toEqual({ key: 'last_visit_date', direction: 'desc' });
    expect(describeSort(DEFAULT_PATIENT_SORT)).toBe('most recent first');
    expect(ids(sortPatients(list, DEFAULT_PATIENT_SORT))).toEqual([2, 3, 1, 4]);
  });

  test('patients seen the same day: the most recently registered first', () => {
    const today = [
      person(1, 'Early', { last_visit_date: '2026-11-10', last_visit_at: '2026-11-10T01:00:00Z' }),
      person(2, 'Yesterday', { last_visit_date: '2026-11-09', last_visit_at: '2026-11-09T09:00:00Z' }),
      person(3, 'Late', { last_visit_date: '2026-11-10', last_visit_at: '2026-11-10T03:00:00Z' }),
    ];
    expect(ids(sortPatients(today, DEFAULT_PATIENT_SORT))).toEqual([3, 1, 2]);
    expect(ids(sortPatients(today, nextPatientSort(DEFAULT_PATIENT_SORT, 'last_visit_date')))).toEqual([2, 1, 3]);
  });

  test('names sort A to Z ignoring case, with numbers in order; a second click flips a column', () => {
    const byName = nextPatientSort(DEFAULT_PATIENT_SORT, 'english_name');
    expect(byName).toEqual({ key: 'english_name', direction: 'asc' });
    expect(describeSort(byName)).toBe('A to Z');
    expect(ids(sortPatients(list, byName))).toEqual([2, 1, 4, 3]);
    const flipped = nextPatientSort(byName, 'english_name');
    expect(flipped).toEqual({ key: 'english_name', direction: 'desc' });
    expect(ids(sortPatients(list, flipped))).toEqual([3, 4, 1, 2]);
    // Another column starts ascending, except Last Seen, which starts with the most recent.
    expect(nextPatientSort(flipped, 'age')).toEqual({ key: 'age', direction: 'asc' });
    expect(nextPatientSort(flipped, 'last_visit_date')).toEqual({ key: 'last_visit_date', direction: 'desc' });
  });

  test('dates, age and station sort by value; empty cells always come last', () => {
    expect(ids(sortPatients(list, { key: 'date_of_birth', direction: 'asc' }))).toEqual([3, 1, 4, 2]);
    // Youngest first.
    expect(ids(sortPatients(list, { key: 'age', direction: 'asc' }))).toEqual([2, 4, 1, 3]);
    expect(ids(sortPatients(list, { key: 'last_visit_date', direction: 'desc' }))).toEqual([2, 3, 1, 4]);
    // Clinic order: Triage before Dental; patients not in the queue last either way.
    expect(ids(sortPatients(list, { key: 'current_station', direction: 'asc' }))).toEqual([3, 1, 2, 4]);
    expect(ids(sortPatients(list, { key: 'current_station', direction: 'desc' }))).toEqual([1, 3, 2, 4]);
    expect(ids(sortPatients(list, { key: 'phone_number', direction: 'asc' }))).toEqual([1, 3, 2, 4]);
  });
  test('patients finished today sort after every station, before patients not seen today', () => {
    const withFinished = [...list, person(5, 'Dara', { finished_visit_id: 15, finished_station: 'consultation' })];
    expect(ids(sortPatients(withFinished, { key: 'current_station', direction: 'asc' }))).toEqual([3, 1, 5, 2, 4]);
    expect(ids(sortPatients(withFinished, { key: 'current_station', direction: 'desc' }))).toEqual([5, 1, 3, 2, 4]);
  });

  test('sorting does not change the list it was given', () => {
    const frozen = Object.freeze([...list]);
    sortPatients(frozen, { key: 'age', direction: 'desc' });
    expect(ids(frozen)).toEqual([1, 2, 3, 4]);
  });
});

describe('the table', () => {
  const text = node => node.children.flatMap(child => (typeof child === 'string' ? [child] : text(child))).join('');
  let renderer;
  afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); renderer = null; push.mockClear(); });
  const render = async patients => { await act(async () => { renderer = create(React.createElement(PatientTable, { patients })); }); };
  const names = () => renderer.root.findAllByType('tr').slice(1).map(row => text(row.findAllByType('td')[1]));
  const header = label => renderer.root.findAllByType('th').find(th => text(th) === label);

  test('clicking a header sorts by it, clicking again flips it, and only the sorted column is marked', async () => {
    await render([person(1, 'Bo', { sex: 'M', last_visit_date: '2026-11-01' }), person(2, 'Ann', { sex: 'F', last_visit_date: '2026-10-01' }),
      person(3, 'Cy', { sex: 'M', last_visit_date: '2026-11-10' })]);
    // Opens sorted by Last Seen, most recent first, with that header raised and its arrow coloured.
    expect(names()).toEqual(['Cy', 'Bo', 'Ann']);
    expect(header('Last Seen').props['aria-sort']).toBe('descending');
    expect(header('Last Seen').findByType('button').props.className).toMatch(/font-semibold/);
    expect(header('Last Seen').findByType('button').props.title).toBe('Reverse order');
    expect(text(renderer.root.findByType('caption'))).toBe('Patients sorted by Last Seen, most recent first');
    await act(async () => header('English Name').findByType('button').props.onClick());
    expect(names()).toEqual(['Ann', 'Bo', 'Cy']);
    expect(header('English Name').props['aria-sort']).toBe('ascending');
    expect(header('Last Seen').props['aria-sort']).toBeUndefined();
    expect(header('Last Seen').findByType('button').props.className).not.toMatch(/font-semibold/);
    // The arrow points the way the values grow: down for A to Z, up for Z to A.
    const arrow = label => header(label).findByType('button').findByProps({ 'aria-hidden': 'true' }).type;
    expect(arrow('English Name')).toBe(ArrowDown);
    await act(async () => header('English Name').findByType('button').props.onClick());
    expect(names()).toEqual(['Cy', 'Bo', 'Ann']);
    expect(header('English Name').props['aria-sort']).toBe('descending');
    expect(arrow('English Name')).toBe(ArrowUp);
    await act(async () => header('Sex').findByType('button').props.onClick());
    expect(names()).toEqual(['Ann', 'Bo', 'Cy']);
    expect(header('Sex').props['aria-sort']).toBe('ascending');
    expect(header('English Name').props['aria-sort']).toBeUndefined();
    expect(header('Sex').findByType('button').props.className).toMatch(/cursor-pointer/);
    // Actions can't be sorted.
    expect(header('Actions').findAllByType('button')).toHaveLength(0);
  });

  test('a queued patient shows their station and opens there; others show nothing and do nothing', async () => {
    await render([person(1, 'Ann', { queue_visit_id: 7, current_station: 'dental' }), person(2, 'Bo')]);
    const [ann, bo] = renderer.root.findAllByType('tr').slice(1);
    const stationCell = row => text(row.findAllByType('td')[10]);
    expect(stationCell(ann)).toBe('Dental');
    expect(stationCell(bo)).toBe('');
    const click = (row, target = {}) => row.props.onClick({ target: { closest: () => null, ...target }, currentTarget: { contains: () => true } });
    await act(async () => click(ann));
    expect(push).toHaveBeenCalledWith('/dental?visit=7');
    push.mockClear();
    await act(async () => click(bo));
    expect(push).not.toHaveBeenCalled();
    expect(bo.props.className).toMatch(/cursor-default/);
    expect(bo.props.tabIndex).toBeUndefined();
    // The row's own buttons don't open the station.
    await act(async () => click(ann, { closest: () => ({}) }));
    expect(push).not.toHaveBeenCalled();
  });

  test('a finished patient: the whole row opens "Bring back into screening", for accounts that may move patients', async () => {
    const dara = person(3, 'Dara', { finished_visit_id: 15, finished_station: 'consultation', finished_stations: ['triage', 'consultation'] });
    const click = (row, target = {}) => row.props.onClick({ target: { closest: () => null, ...target }, currentTarget: { contains: () => true } });
    const row = () => renderer.root.findAllByType('tr')[1];
    const badgeOpen = () => renderer.root.findByProps({ 'data-finished': true }).props['data-open'];
    // Without "Edit today's queue" the row does nothing (the badge explains why).
    account = { token: 't', role: 'user', permissions: ['view_today'] };
    await render([dara]);
    expect(row().props.className).toMatch(/cursor-default/);
    await act(async () => click(row()));
    expect(badgeOpen()).toBe(false);
    await act(async () => renderer.unmount());

    account = { token: 't', role: 'user', permissions: ['view_today', 'edit_today'] };
    try {
      await render([dara]);
      expect(row().props.className).toMatch(/cursor-pointer/);
      expect(row().props.tabIndex).toBe(0);
      expect(row().props['aria-label']).toBe('Dara finished today. Bring back into screening');
      // The row's own action buttons don't open it.
      await act(async () => click(row(), { closest: () => ({}) }));
      expect(badgeOpen()).toBe(false);
      await act(async () => click(row()));
      expect(badgeOpen()).toBe(true);
      expect(row().props['aria-current']).toBe(true);
      expect(push).not.toHaveBeenCalled();
      await act(async () => renderer.unmount());
      // Enter on the focused row opens it too.
      await render([dara]);
      const preventDefault = jest.fn();
      await act(async () => row().props.onKeyDown({ key: 'Enter', target: 'row', currentTarget: 'row', preventDefault }));
      expect(badgeOpen()).toBe(true);
      expect(preventDefault).toHaveBeenCalled();
    } finally {
      account = { token: 't', role: 'user' };
    }
  });
});

describe('queue numbers', () => {
  const { matchesPatientSearch } = require('../src/lib/patientSearch');
  const list = [
    person(1, 'Sophea', { queue_no: '12' }),
    person(2, 'Dara', { queue_no: '112' }),
    person(3, 'Chan', { queue_no: '2' }),
    person(4, 'Bopha', { queue_no: '12A', khmer_name: 'បុប្ផា' }),
    person(5, 'Vuthy 12', { queue_no: null }),
  ];
  const found = term => list.filter(p => matchesPatientSearch(p, term)).map(p => p.id);

  test('a queue number finds exactly that number; names still match as before', () => {
    expect(found('12')).toEqual([1, 5]); // 12, and a name containing "12"; not 112 or 12A
    expect(found(' 012 ')).toEqual([1]);
    expect(found('12a')).toEqual([4]);
    expect(found('so')).toEqual([1]);
    expect(found('បុប្ផា')).toEqual([4]);
    expect(found('')).toEqual([1, 2, 3, 4, 5]);
  });

  test('Queue No. sorts by number, patients without one last', () => {
    expect(ids(sortPatients(list, { key: 'queue_no', direction: 'asc' }))).toEqual([3, 1, 4, 2, 5]);
    expect(describeSort({ key: 'queue_no', direction: 'asc' })).toBe('lowest number first');
  });
});
