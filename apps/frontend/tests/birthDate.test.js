// Dates of birth are typed as DD/MM/YYYY, or picked by decade, year, month and day
// (lib/birthDate.ts, components/shared/DateOfBirthInput.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('../src/components/ui/input', () => ({ Input: props => require('react').createElement('input', props) }));
jest.mock('../src/components/ui/dialog', () => {
  const React = require('react');
  const pass = ({ children }) => React.createElement('div', null, children);
  return { Dialog: ({ open, children }) => (open ? React.createElement('div', null, children) : null),
    DialogContent: pass, DialogHeader: pass, DialogTitle: pass, DialogDescription: pass };
});
jest.mock('../src/stores/useHostClockStore', () => ({ hostToday: () => '2026-12-13' }));
const { tidyTypedDate, readTypedDate, isoToTyped } = require('../src/lib/birthDate');
const DateOfBirthInput = require('../src/components/shared/DateOfBirthInput').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = '2026-12-13';

test.each([
  ['1', '1'],
  ['13', '13'],
  ['131', '13/1'],
  ['1312', '13/12'],
  ['13121985', '13/12/1985'],
  ['13/12/1985', '13/12/1985'],
  ['1/2/1985', '01/02/1985'],
  ['5.3.1985', '05/03/1985'],
  ['13/', '13/'],
  ['13//', '13/'],
  ['13/12/19857', '13/12/1985'],
  ['ab13x12', '13/12'],
])('typing %p shows %p', (typed, shown) => {
  expect(tidyTypedDate(typed)).toBe(shown);
});

test('a whole, real date reads as YYYY-MM-DD', () => {
  expect(readTypedDate('05/03/1985', TODAY)).toEqual({ state: 'valid', iso: '1985-03-05' });
  expect(readTypedDate('29/02/2024', TODAY)).toEqual({ state: 'valid', iso: '2024-02-29' });
  expect(readTypedDate('13/12/2026', TODAY)).toEqual({ state: 'valid', iso: '2026-12-13' });
  expect(readTypedDate('', TODAY)).toEqual({ state: 'empty' });
});

test('unfinished dates and impossible ones are refused with a reason', () => {
  expect(readTypedDate('05/03', TODAY).state).toBe('incomplete');
  expect(readTypedDate('05/03/85', TODAY).state).toBe('incomplete');
  expect(readTypedDate('29/02/2023', TODAY)).toMatchObject({ state: 'invalid', message: 'Feb 2023 has no day 29.' });
  expect(readTypedDate('01/13/1985', TODAY)).toMatchObject({ state: 'invalid' });
  expect(readTypedDate('14/12/2026', TODAY).message).toMatch(/future/);
  expect(readTypedDate('01/01/1890', TODAY).message).toMatch(/older than 130/);
});

test('a stored date shows as DD/MM/YYYY', () => {
  expect(isoToTyped('1985-03-05')).toBe('05/03/1985');
  expect(isoToTyped('1985-03-05T00:00:00.000Z')).toBe('05/03/1985');
  expect(isoToTyped('')).toBe('');
  expect(isoToTyped(null)).toBe('');
});

describe('DateOfBirthInput', () => {
  let renderer;
  const render = async (props) => {
    await act(async () => { renderer = create(React.createElement(DateOfBirthInput, { id: 'dob', ...props })); });
  };
  const input = () => renderer.root.findByType('input');
  const buttons = () => renderer.root.findAllByType('button');
  afterEach(async () => { if (renderer) await act(async () => renderer.unmount()); });

  test('typing passes on the date once it is whole, and nothing before', async () => {
    const onChange = jest.fn();
    const onErrorChange = jest.fn();
    await render({ value: '', onChange, onErrorChange });
    await act(async () => input().props.onChange({ target: { value: '0503' } }));
    expect(input().props.value).toBe('05/03');
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(onErrorChange).toHaveBeenLastCalledWith(expect.stringMatching(/DD\/MM\/YYYY/));
    await act(async () => input().props.onChange({ target: { value: '05/031985' } }));
    expect(input().props.value).toBe('05/03/1985');
    expect(onChange).toHaveBeenLastCalledWith('1985-03-05');
    expect(onErrorChange).toHaveBeenLastCalledWith(null);
  });

  test('an unfinished date shows its message once the field is left', async () => {
    await render({ value: '', onChange: () => {} });
    await act(async () => input().props.onChange({ target: { value: '0503' } }));
    expect(renderer.root.findAll((n) => n.type === 'p')).toHaveLength(0);
    await act(async () => input().props.onBlur());
    expect(renderer.root.findAll((n) => n.type === 'p')[0].children.join('')).toMatch(/Finish the date/);
  });

  test('a date set from outside shows, and emptying the form empties the field', async () => {
    await render({ value: '1985-03-05', onChange: () => {} });
    expect(input().props.value).toBe('05/03/1985');
    await act(async () => renderer.update(React.createElement(DateOfBirthInput, { id: 'dob', value: '', onChange: () => {} })));
    expect(input().props.value).toBe('');
  });

  test('the picker goes decade, year, month, day', async () => {
    const onChange = jest.fn();
    await render({ value: '', onChange });
    await act(async () => buttons()[0].props.onClick());
    const decade = buttons().find((b) => b.props.children?.join?.('') === '1980–1989');
    await act(async () => decade.props.onClick());
    await act(async () => buttons().find((b) => b.props.children === 1985).props.onClick());
    await act(async () => buttons().find((b) => b.props.children === 'Mar').props.onClick());
    await act(async () => buttons().find((b) => b.props['aria-label'] === '5 Mar 1985').props.onClick());
    expect(onChange).toHaveBeenLastCalledWith('1985-03-05');
    expect(input().props.value).toBe('05/03/1985');
  });

  test('the picker cannot choose a day after today', async () => {
    await render({ value: '', onChange: () => {} });
    await act(async () => buttons()[0].props.onClick());
    await act(async () => buttons().find((b) => b.props.children?.join?.('') === '2020–2029').props.onClick());
    expect(buttons().find((b) => b.props.children === 2027).props.disabled).toBe(true);
    await act(async () => buttons().find((b) => b.props.children === 2026).props.onClick());
    await act(async () => buttons().find((b) => b.props.children === 'Dec').props.onClick());
    expect(buttons().find((b) => b.props['aria-label'] === '13 Dec 2026').props.disabled).toBe(false);
    expect(buttons().find((b) => b.props['aria-label'] === '14 Dec 2026').props.disabled).toBe(true);
  });
});
