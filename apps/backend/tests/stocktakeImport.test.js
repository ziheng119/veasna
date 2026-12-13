// The December 2026 stock-take (scripts/data/stocktake-2026-12.json) and its checks.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadStocktake } = require('../scripts/importStocktake');

const total = (drugs, unit) => drugs.filter(d => d.unit === unit).length;

test('the stock-take has 81 drugs, each with one of the units and a whole stock count', () => {
  const drugs = loadStocktake();
  expect(drugs).toHaveLength(81);
  expect([total(drugs, 'pills'), total(drugs, 'bottles'), total(drugs, 'tubes'), total(drugs, 'inhalers'), total(drugs, 'sachets')])
    .toEqual([45, 14, 20, 1, 1]);
  const byName = Object.fromEntries(drugs.map(d => [d.drug_name, d]));
  // Boxes times the count per box; rows of the same drug and dose summed.
  expect(byName['Paracetamol 500mg']).toEqual({ drug_name: 'Paracetamol 500mg', unit: 'pills', stock_count: 5000 });
  expect(byName['Prednisolone 5mg'].stock_count).toBe(524);
  expect(byName['Oral rehydration salts (Timo) 5g']).toMatchObject({ unit: 'sachets', stock_count: 150 });
  expect(byName['Albendazole 400mg']).toMatchObject({ unit: 'pills', stock_count: 100 }); // 1 per box
  // The 13 December update's Box 7 creams, with the dose the sheet shows as a percentage.
  expect(byName['Tretinoin cream 0.05%']).toMatchObject({ unit: 'tubes', stock_count: 4 });
  expect(byName['Ketoconazole shampoo 2%']).toMatchObject({ unit: 'bottles', stock_count: 2 });
  // Left out: the red rows and the expired Gentamicin.
  expect(drugs.some(d => /White Siang|SaRa|Gentamicin/.test(d.drug_name))).toBe(false);
});

test('a stock-take with a repeated name, an unknown unit or a part count is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stocktake-'));
  const file = drugs => { const f = path.join(dir, `${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify({ drugs })); return f; };
  const ok = { drug_name: 'A', unit: 'pills', stock_count: 1 };
  expect(() => loadStocktake(file([ok, ok]))).toThrow(/listed twice/);
  expect(() => loadStocktake(file([{ ...ok, unit: 'boxes' }]))).toThrow(/unit must be one of/);
  expect(() => loadStocktake(file([{ ...ok, stock_count: 2.5 }]))).toThrow(/whole number/);
  expect(() => loadStocktake(file([{ ...ok, drug_name: ' A' }]))).toThrow(/padded/);
  expect(() => loadStocktake(file([]))).toThrow(/no drugs/);
  fs.rmSync(dir, { recursive: true });
});
