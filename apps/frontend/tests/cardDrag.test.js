// Dragging queue cards (hooks/useCardDrag.ts): the list scrolls while a card is held near its edges.
const { edgeScrollStep } = require('../src/hooks/useCardDrag');

describe('scrolling the list while dragging near its edges (edgeScrollStep)', () => {
  const box = { left: 0, right: 400, top: 100, bottom: 600 };
  test('nothing in the middle of the box or beside it', () => {
    expect(edgeScrollStep(box, 200, 350)).toBe(0);
    expect(edgeScrollStep(box, 500, 110)).toBe(0);
  });
  test('near the top it scrolls up, near the bottom down, faster closer to the edge', () => {
    expect(edgeScrollStep(box, 200, 150)).toBeLessThan(0);
    expect(edgeScrollStep(box, 200, 102)).toBeLessThan(edgeScrollStep(box, 200, 150));
    expect(edgeScrollStep(box, 200, 550)).toBeGreaterThan(0);
    expect(edgeScrollStep(box, 200, 598)).toBeGreaterThan(edgeScrollStep(box, 200, 550));
  });
  test('just past the edge keeps the fastest speed; far away stops', () => {
    expect(edgeScrollStep(box, 200, 60)).toBe(-16);
    expect(edgeScrollStep(box, 200, 640)).toBe(16);
    expect(edgeScrollStep(box, 200, 0)).toBe(0);
    expect(edgeScrollStep(box, 200, 800)).toBe(0);
  });
});
