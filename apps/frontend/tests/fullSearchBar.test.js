// The Patient List search box and its clear button have names (components/patient-list/FullSearchBar.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('../src/assets/icons/CrossIcon', () => ({ CrossIcon: () => null }));
jest.mock('../src/assets/icons', () => ({ SearchIcon: () => null }));
const { FullSearchBar } = require('../src/components/patient-list/FullSearchBar');

global.IS_REACT_ACT_ENVIRONMENT = true;

test('the box keeps its name while typing, and the × button clears it', async () => {
  const onSearchChange = jest.fn();
  let renderer;
  await act(async () => { renderer = create(React.createElement(FullSearchBar, { placeholder: "Search by name or today's queue number", onSearchChange })); });
  const box = renderer.root.findByType('input');
  expect(box.props['aria-label']).toBe("Search by name or today's queue number");
  await act(async () => box.props.onChange({ target: { value: 'Sok' } }));
  expect(onSearchChange).toHaveBeenLastCalledWith('Sok');
  const clear = renderer.root.findByType('button');
  expect(clear.props['aria-label']).toBe('Clear search');
  await act(async () => clear.props.onClick());
  expect(onSearchChange).toHaveBeenLastCalledWith('');
  expect(renderer.root.findByType('input').props.value).toBe('');
  await act(async () => renderer.unmount());
});
