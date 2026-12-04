// Pharmacy medication table: sorting by column (lib/drugSort.ts).
const { sortDrugs, nextDrugSort, describeDrugSort, DEFAULT_DRUG_SORT } = require('../src/lib/drugSort');

const drug = (id, drug_name, stock_count, more = {}) => ({ id, drug_name, stock_count, last_updated_at: '2026-12-01T10:00:00Z', ...more });
const ids = list => list.map(d => d.id);

const list = [
  drug(1, 'Paracetamol 500mg', 40, { reserved_count: 12, available_count: 28, last_updated_at: '2026-12-04T09:00:00Z' }),
  drug(2, 'amoxicillin 250mg', 24, { reserved_count: 0, available_count: 24 }),
  drug(3, 'Ibuprofen 400mg', 0, { reserved_count: 0, available_count: 0, last_updated_at: '2026-12-03T09:00:00Z' }),
  drug(4, 'Cetirizine 10mg', 24),
];

test('the default is Drug Name, A to Z, ignoring case', () => {
  expect(DEFAULT_DRUG_SORT).toEqual({ key: 'drug_name', direction: 'asc' });
  expect(describeDrugSort(DEFAULT_DRUG_SORT)).toBe('A to Z');
  expect(ids(sortDrugs(list, DEFAULT_DRUG_SORT))).toEqual([2, 4, 3, 1]);
});

test('counts sort as numbers, ties by name; available falls back to stock', () => {
  expect(ids(sortDrugs(list, { key: 'stock_count', direction: 'asc' }))).toEqual([3, 2, 4, 1]);
  expect(ids(sortDrugs(list, { key: 'available_count', direction: 'desc' }))).toEqual([1, 2, 4, 3]);
  expect(ids(sortDrugs(list, { key: 'reserved_count', direction: 'desc' }))[0]).toBe(1);
});

test('status puts out of stock first; Last Updated starts most recent first', () => {
  expect(ids(sortDrugs(list, { key: 'status', direction: 'asc' }))[0]).toBe(3);
  const updated = nextDrugSort(DEFAULT_DRUG_SORT, 'last_updated_at');
  expect(updated).toEqual({ key: 'last_updated_at', direction: 'desc' });
  expect(ids(sortDrugs(list, updated)).slice(0, 2)).toEqual([1, 3]);
  expect(nextDrugSort(updated, 'last_updated_at').direction).toBe('asc');
});
