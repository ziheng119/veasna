// A labelled text box: the label names the box (components/shared/VerticalLabelInputPair.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
const VerticalLabelInputPair = require('../src/components/shared/VerticalLabelInputPair').default;

global.IS_REACT_ACT_ENVIRONMENT = true;

test('the label is tied to its text box, and typing still reaches the form', async () => {
  const onChange = jest.fn();
  let renderer;
  await act(async () => { renderer = create(React.createElement(VerticalLabelInputPair, { label: 'Diagnosis', value: '', onChangeFunction: onChange })); });
  const label = renderer.root.findByType('label');
  const box = renderer.root.findByType('textarea');
  expect(label.children.join('')).toBe('Diagnosis');
  expect(label.props.htmlFor).toBeTruthy();
  expect(label.props.htmlFor).toBe(box.props.id);
  await act(async () => box.props.onChange({ target: { value: 'Cataract' } }));
  expect(onChange).toHaveBeenCalledWith('Cataract');
  await act(async () => renderer.unmount());
});
