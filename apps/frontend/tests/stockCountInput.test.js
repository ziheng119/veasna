// The pharmacy's stock count control says which medicine it is for (components/pharmacy/StockCountInput.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
const { StockCountInput } = require('../src/components/pharmacy/StockCountInput');

global.IS_REACT_ACT_ENVIRONMENT = true;

test('the count box and the − and + buttons are named for the medicine', async () => {
  const onCountChange = jest.fn();
  let renderer;
  await act(async () => { renderer = create(React.createElement(StockCountInput, { count: 3, drugName: 'Paracetamol 500mg', onCountChange })); });
  expect(renderer.root.findByType('input').props['aria-label']).toBe('Stock count of Paracetamol 500mg');
  const [less, more] = renderer.root.findAllByType('button');
  expect([less.props['aria-label'], more.props['aria-label']]).toEqual(['One less Paracetamol 500mg', 'One more Paracetamol 500mg']);
  expect([less.props.type, more.props.type]).toEqual(['button', 'button']);
  await act(async () => more.props.onClick());
  expect(onCountChange).toHaveBeenLastCalledWith(4);
  await act(async () => renderer.unmount());
});
