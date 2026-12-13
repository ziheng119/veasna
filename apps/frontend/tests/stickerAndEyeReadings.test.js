// Registration sticker colours on queue cards, and the order of the Snellen readings.
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../src/components/shared/PageCard', () => ({ PageCard: ({ children }) => React.createElement('section', null, children) }));
jest.mock('../src/components/ui/badge', () => ({ Badge: ({ children }) => React.createElement('span', null, children) }));
jest.mock('../src/components/ui/button', () => ({ Button: props => React.createElement('button', props) }));
jest.mock('../src/components/ui/input', () => ({ Input: props => React.createElement('input', props) }));
const { PatientQueue } = require('../src/components/home/PatientQueue');
const { findSticker } = require('../src/components/shared/StickerTag');
const { EYE_READING_FIELDS, REQUIRED_EYE_READING_FIELDS } = require('../src/components/shared/EyeReadingsGrid');
const { DEFAULT_FORM_OPTIONS } = require('../src/stores/useFormOptionsStore');
global.IS_REACT_ACT_ENVIRONMENT = true;

test('readings go without pinhole, with pinhole, then with glasses, which is optional', () => {
  expect(EYE_READING_FIELDS).toEqual([
    'left_without_pinhole', 'right_without_pinhole', 'left_with_pinhole', 'right_with_pinhole', 'left_with_glasses', 'right_with_glasses',
  ]);
  expect(REQUIRED_EYE_READING_FIELDS).toEqual(['left_without_pinhole', 'right_without_pinhole', 'left_with_pinhole', 'right_with_pinhole']);
  expect(DEFAULT_FORM_OPTIONS.snellen.map(option => option.label)).toEqual(
    ['6/3', '6/4.5', '6/6', '6/7.5', '6/9', '6/12', '6/15', '6/18', '6/24', '6/30', '6/36', '6/60']);
});

test('a sticker is looked up by id; one removed from the list still shows, in grey', () => {
  const colours = DEFAULT_FORM_OPTIONS.sticker_colours;
  expect(colours).toHaveLength(15);
  expect(findSticker(colours, 'light_blue')).toEqual({ label: 'Light blue', colour: '#8ccbf2' });
  expect(findSticker(colours, 'tartan_plaid')).toEqual({ label: 'tartan plaid', colour: '#9ca3af' });
  expect(findSticker(colours, null)).toBeNull();
});

test('the queue card shows the sticker colour beside the number and says it to screen readers', async () => {
  global.localStorage = { getItem: () => null, setItem: () => {} }; global.window = new EventTarget();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(PatientQueue, { patients: [
        { visit_id: 1, queue_no: '4', english_name: 'Alice', timestamp: '08:00 AM', sticker_colour: 'gold', age: 56, sex: 'F' },
        { visit_id: 2, queue_no: '5', english_name: 'Bob', timestamp: '08:05 AM', age: null, sex: 'M' },
      ] }));
    });
    const tags = renderer.root.findAll(node => node.type === 'span' && node.props['data-sticker']);
    expect(tags).toHaveLength(1);
    expect(tags[0].props.title).toBe('Gold sticker');
    expect(tags[0].props.style.backgroundColor).toBe('#d4af37');
    // The card is named by what it shows; the sticker colour is screen-reader text inside it.
    const words = (button) => button.findAll(n => typeof n.children?.[0] === 'string').map(n => n.children.join('')).join(' ');
    const cards = renderer.root.findAllByType('button').filter(button => button.props.onClick && button.findAll(n => n.props['data-queue-no']).length);
    expect(cards.map(card => card.props['aria-label'])).toEqual([undefined, undefined]);
    expect(words(cards[0])).toContain('4');
    expect(words(cards[0])).toContain(', gold sticker');
    expect(words(cards[0])).toContain('Alice');
    expect(words(cards[1])).not.toContain('sticker');
    // An unknown age is left out rather than shown as "y".
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain('"56y, F"');
    expect(text).toContain('"M"');
    expect(text).not.toMatch(/"y, M"/);
  } finally {
    renderer?.unmount();
    log.mockRestore();
  }
});

test('readings are in metres: Station data refuses a Snellen list in feet', () => {
  const { draftError } = require('../src/components/station-data/OptionListEditor');
  const { normalizeSnellenMetres } = require('../src/lib/snellen');
  expect(normalizeSnellenMetres(' 6 / 7.5 ')).toBe('6/7.5');
  expect(normalizeSnellenMetres('20/20')).toBeNull();
  expect(draftError('snellen', [{ id: '6/6', label: '6/6' }])).toBeNull();
  expect(draftError('snellen', [{ id: '20/20', label: '20/20' }])).toBe('"20/20" is not a Snellen reading in metres such as 6/6 or 6/12.');
});
