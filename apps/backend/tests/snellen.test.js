const { normalizeSnellenFields, normalizeSnellenMetres } = require('../utils/snellen');

describe('Snellen readings in metres', () => {
  test.each([['6/6', '6/6'], [' 6 / 7.5 ', '6/7.5'], ['6/60', '6/60'], ['20/20', null], ['6', null], ['', null]])(
    'normalizeSnellenMetres(%p) -> %p', (input, expected) => expect(normalizeSnellenMetres(input)).toBe(expected));

  test('new readings must be in metres; blank is not taken', () => {
    expect(normalizeSnellenFields({ a: '6/9', b: '' }, ['a', 'b'])).toEqual({ values: { a: '6/9', b: null } });
    expect(normalizeSnellenFields({ a: '20/40' }, ['a']).error).toMatch(/a must be a Snellen reading in metres/);
  });

  test('a reading saved in feet is kept exactly as recorded when sent back unchanged', () => {
    expect(normalizeSnellenFields({ a: '20 / 40' }, ['a'], { a: '20/40' })).toEqual({ values: { a: '20/40' } });
    expect(normalizeSnellenFields({ a: '20/60' }, ['a'], { a: '20/40' }).error).toBeDefined();
    expect(normalizeSnellenFields({ a: '' }, ['a'], { a: '20/40' })).toEqual({ values: { a: null } });
  });
});
