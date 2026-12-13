// PageCard's title can be a heading of the page (components/shared/PageCard.tsx).
const React = require('react');
const { act, create } = require('react-test-renderer');
const { PageCard } = require('../src/components/shared/PageCard');

global.IS_REACT_ACT_ENVIRONMENT = true;

const render = async (props) => {
  let renderer;
  await act(async () => { renderer = create(React.createElement(PageCard, { title: 'Patient Registration', ...props }, 'body')); });
  return renderer;
};

test('the title is plain text by default', async () => {
  const renderer = await render({});
  expect(renderer.root.findAllByType('h1')).toHaveLength(0);
  expect(renderer.root.findAll(n => n.type === 'span' && n.children.join('') === 'Patient Registration')).toHaveLength(1);
});

test('titleAs makes it a heading at that level', async () => {
  const renderer = await render({ titleAs: 'h1' });
  expect(renderer.root.findByType('h1').children.join('')).toBe('Patient Registration');
});
