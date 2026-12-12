// Drug units (pills, bottles, ...) and the total stock level on the pharmacy routes, with the
// database mocked: what is validated and what is written.
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../config/db', () => ({ query: jest.fn(), pool: { connect: jest.fn() } }));
jest.mock('../utils/ensureSchema', () => {
  const done = async () => {};
  return { ensurePharmacyNumericStock: done, ensurePrescriptions: done, ensureDrugUnits: done };
});
const db = require('../config/db');
const { authorizeApi } = require('../middleware/authorizeApi');
const pharmacyRoutes = require('../routes/pharmacy');
const { UNIT_IDS } = require('../utils/drugUnits');

const app = express();
app.use(express.json());
app.use('/api', authorizeApi);
app.use('/api/pharmacy', pharmacyRoutes);

const ADMIN = { id: 1, role: 'admin', is_active: true };
const send = (method, url, body) => request(app)[method](url)
  .set('Authorization', `Bearer ${jwt.sign({ id: 1 }, process.env.JWT_SECRET)}`)
  .send(body);

// Queries other than the account lookup, in order: [sql, params].
const writes = () => db.query.mock.calls.filter(([sql]) => !sql.includes('FROM users'));

let originalSecret;
beforeAll(() => {
  originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'drug-units-test';
});
afterAll(() => {
  if (originalSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalSecret;
});
beforeEach(() => {
  db.query.mockReset();
  db.query.mockImplementation(async (sql) => (sql.includes('FROM users') ? { rows: [ADMIN] } : { rows: [{ id: 5 }], rowCount: 1 }));
  db.pool.connect.mockReset();
});

test('the units are pills, bottles, tubes, inhalers and sachets', () => {
  expect(UNIT_IDS).toEqual(['pills', 'bottles', 'tubes', 'inhalers', 'sachets']);
});

describe('adding a drug', () => {
  test.each([[undefined], [''], ['boxes'], ['Pills']])('needs one of the units (unit %p is refused)', async (unit) => {
    const res = await send('post', '/api/pharmacy', { drug_name: 'Paracetamol 500mg', stock_count: 10, unit }).expect(400);
    expect(res.body.error).toMatch(/unit must be one of: pills, bottles, tubes, inhalers, sachets/);
    expect(writes()).toHaveLength(0);
  });

  test('saves the unit, and a starting stock above 0 becomes the total stock level', async () => {
    await send('post', '/api/pharmacy', { drug_name: ' Paracetamol 500mg ', stock_count: 2800, unit: 'pills' }).expect(201);
    const [sql, params] = writes()[0];
    expect(sql).toMatch(/INSERT INTO pharmacy \(drug_name, stock_count, unit, total_stock_level, last_updated_by\)/);
    expect(params).toEqual(['Paracetamol 500mg', 2800, 'pills', 2800, 1]);
  });

  test('a starting stock of 0 leaves the total stock level empty', async () => {
    await send('post', '/api/pharmacy', { drug_name: 'Albendazole 400mg', stock_count: 0, unit: 'pills' }).expect(201);
    expect(writes()[0][1]).toEqual(['Albendazole 400mg', 0, 'pills', null, 1]);
  });
});

describe('changing a drug', () => {
  test('the unit can be set to any of the units, and nothing else', async () => {
    await send('patch', '/api/pharmacy/5/unit', { unit: 'litres' }).expect(400);
    expect(writes()).toHaveLength(0);
    await send('patch', '/api/pharmacy/5/unit', { unit: 'bottles' }).expect(200);
    const [sql, params] = writes()[0];
    expect(sql).toMatch(/UPDATE pharmacy p SET unit = \$1/);
    expect(params).toEqual(['bottles', 1, '5']);
  });

  test('the total stock level is a positive whole number', async () => {
    for (const total_stock_level of [0, -3, 2.5, 'lots', null]) {
      await send('patch', '/api/pharmacy/5/stock-level', { total_stock_level }).expect(400);
    }
    expect(writes()).toHaveLength(0);
    await send('patch', '/api/pharmacy/5/stock-level', { total_stock_level: 500 }).expect(200);
    expect(writes()[0][0]).toMatch(/UPDATE pharmacy p SET total_stock_level = \$1/);
    expect(writes()[0][1]).toEqual([500, 1, '5']);
  });

  test('answers 404 for a drug that is gone', async () => {
    db.query.mockImplementation(async (sql) => (sql.includes('FROM users') ? { rows: [ADMIN] } : { rows: [] }));
    await send('patch', '/api/pharmacy/9/unit', { unit: 'tubes' }).expect(404);
  });

  test('a stock-take fills an empty total stock level with a count above 0 and keeps one already set', async () => {
    const queries = [];
    const client = {
      query: jest.fn(async (sql, params) => {
        queries.push([sql, params]);
        if (sql.includes('FOR UPDATE')) return { rows: [{ id: 5, stock_count: 0, total_stock_level: null }] };
        if (sql.includes('AS reserved')) return { rows: [{ reserved: 0 }] };
        if (sql.startsWith('UPDATE')) return { rows: [{ id: 5, stock_count: 300, total_stock_level: 300 }] };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    db.pool.connect.mockResolvedValue(client);
    await send('patch', '/api/pharmacy/5', { stock_count: 300 }).expect(200);
    const update = queries.find(([sql]) => sql.startsWith('UPDATE pharmacy'));
    expect(update[0]).toMatch(/total_stock_level = COALESCE\(total_stock_level, NULLIF\(\$1, 0\)\)/);
    expect(update[1]).toEqual([300, 1, '5']);
  });
});

test('stats split the total stock by unit and count Medium stock', async () => {
  db.query.mockImplementation(async (sql) => {
    if (sql.includes('FROM users')) return { rows: [ADMIN] };
    if (sql.includes('GROUP BY unit')) return { rows: [{ unit: 'pills', total: 5000 }, { unit: 'bottles', total: 60 }, { unit: null, total: 7 }] };
    return { rows: [{ total_medications: 3, total_stock: 5067, total_reserved: 0, out_of_stock: 0, low_stock: 1, medium_stock: 1 }] };
  });
  const res = await send('get', '/api/pharmacy/stats').expect(200);
  expect(res.body).toMatchObject({ medium_stock: 1, low_stock: 1,
    stock_by_unit: [{ unit: 'pills', total: 5000 }, { unit: 'bottles', total: 60 }, { unit: null, total: 7 }] });
  const stats = writes().find(([sql]) => sql.includes('medium_stock'))[0];
  expect(stats).toMatch(/total_stock_level/);
});
