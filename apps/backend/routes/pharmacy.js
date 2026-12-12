const express = require('express');
const router = express.Router();
const { integerParams, toPositiveInt, toCount, isRequestId } = require('../utils/validation');
// Non-integer IDs in the URL are rejected with 400 before reaching the database.
integerParams(router, ['drugId']);
const db = require('../config/db');
const { authenticateToken } = require('../routes/auth');
const { ensurePharmacyNumericStock, ensurePrescriptions, ensureDrugUnits } = require('../utils/ensureSchema');
const { RESERVED_SQL, lockDrug } = require('../utils/pharmacyStock');
const { isUnit, UNIT_ERROR, stockBandSql } = require('../utils/drugUnits');

// Runs `work(client)` in a transaction; `work` returns { status, body } and anything other than
// 2xx rolls back.
async function inTransaction(res, label, work) {
    let client;
    try {
        client = await db.pool.connect();
    } catch (err) {
        console.error('Failed to acquire database connection:', err);
        return res.status(500).json({ error: 'Database connection unavailable' });
    }
    try {
        await client.query('BEGIN');
        const { status, body } = await work(client);
        await client.query(status < 300 ? 'COMMIT' : 'ROLLBACK');
        if (status === 204) res.status(204).send();
        else res.status(status).json(body);
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        console.error(`Error ${label}:`, err);
        res.status(500).json({ error: 'Internal Server Error' });
    } finally {
        client.release();
    }
}

router.use(async (req, res, next) => {
    try {
        await ensurePharmacyNumericStock();
        await ensurePrescriptions();
        await ensureDrugUnits();
        next();
    } catch (err) {
        console.error('Pharmacy schema migration failed:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET every drug in the pharmacy
router.get('/', authenticateToken, async (req, res) => {
    try {
        // reserved_count: held by pending prescriptions; available_count: what can still be used.
        const query = `
            SELECT p.*, ${RESERVED_SQL} AS reserved_count, p.stock_count - ${RESERVED_SQL} AS available_count
            FROM pharmacy p ORDER BY p.drug_name ASC`;
        const { rows } = await db.query(query);
        res.status(200).json(rows);
    } catch (err) {
        console.error('Error fetching pharmacy stock:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET pharmacy stats. Stock bands use available stock against the total stock level
// (utils/drugUnits.js). stock_by_unit splits total_stock by what it is counted in (unit null:
// drugs without a unit).
router.get('/stats', authenticateToken, async (req, res) => {
    try {
        const band = stockBandSql('stock_count - reserved', 'total_stock_level');
        const query = `
            SELECT
                COUNT(*)::int AS total_medications,
                COALESCE(SUM(stock_count), 0)::int AS total_stock,
                COALESCE(SUM(reserved), 0)::int AS total_reserved,
                COUNT(*) FILTER (WHERE ${band.out})::int AS out_of_stock,
                COUNT(*) FILTER (WHERE ${band.low})::int AS low_stock,
                COUNT(*) FILTER (WHERE ${band.medium})::int AS medium_stock
            FROM (SELECT p.stock_count, p.total_stock_level, ${RESERVED_SQL} AS reserved FROM pharmacy p) s;
        `;
        const byUnit = await db.query(
            `SELECT unit, SUM(stock_count)::int AS total FROM pharmacy GROUP BY unit ORDER BY unit NULLS LAST`);
        const { rows } = await db.query(query);
        res.status(200).json({ ...rows[0], stock_by_unit: byUnit.rows });
    } catch (err) {
        console.error('Error fetching pharmacy stats:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST a new drug to the pharmacy. unit is required; a starting stock above 0 becomes its total
// stock level (the 100% mark), otherwise the first stock-take above 0 sets it.
router.post('/', authenticateToken, async (req, res) => {
    const { drug_name, stock_count, unit } = req.body;
    const last_updated_by = req.user.id;

    if (typeof drug_name !== 'string' || !drug_name.trim() || stock_count === undefined || stock_count === null) {
        return res.status(400).json({ error: 'drug_name and stock_count are required' });
    }

    const count = toCount(stock_count);
    if (count === null) {
        return res.status(400).json({ error: 'stock_count must be a non-negative integer' });
    }
    if (!isUnit(unit)) {
        return res.status(400).json({ error: UNIT_ERROR });
    }

    try {
        const query = `
            INSERT INTO pharmacy (drug_name, stock_count, unit, total_stock_level, last_updated_by)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *;
        `;
        const { rows } = await db.query(query, [drug_name.trim(), count, unit, count > 0 ? count : null, last_updated_by]);
        res.status(201).json(rows[0]);
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ error: 'This drug is already in the pharmacy.' });
        }
        console.error('Error adding drug:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// PATCH an existing drug's stock count (a stock-take). It cannot go below what pending
// prescriptions have reserved. A drug without a total stock level gets this count as its level
// when it is above 0; a level already set is kept.
router.patch('/:drugId', authenticateToken, async (req, res) => {
    const { drugId } = req.params;
    const { stock_count } = req.body;
    const last_updated_by = req.user.id;

    if (stock_count === undefined || stock_count === null) {
        return res.status(400).json({ error: 'stock_count is required' });
    }

    const count = toCount(stock_count);
    if (count === null) {
        return res.status(400).json({ error: 'stock_count must be a non-negative integer' });
    }

    await inTransaction(res, 'updating drug stock', async (client) => {
        const drug = await lockDrug(client, drugId);
        if (!drug) return { status: 404, body: { error: 'Drug not found' } };
        if (count < drug.reserved_count) {
            return {
                status: 409,
                body: {
                    error: `${drug.reserved_count} are reserved by pending prescriptions. Dispense or cancel them first, or set at least ${drug.reserved_count}.`,
                    reserved_count: drug.reserved_count,
                },
            };
        }
        const { rows } = await client.query(
            `UPDATE pharmacy SET stock_count = $1,
                    total_stock_level = COALESCE(total_stock_level, NULLIF($1, 0)),
                    last_updated_at = NOW(), last_updated_by = $2
             WHERE id = $3 RETURNING *`,
            [count, last_updated_by, drugId]
        );
        return { status: 200, body: { ...rows[0], reserved_count: drug.reserved_count, available_count: count - drug.reserved_count } };
    });
});

// POST dispense without a prescription (e.g. a walk-in). Only stock not reserved by pending
// prescriptions can be used. The drug row is locked, so two devices dispensing at once both count.
// Each dispense is recorded in pharmacy_dispenses. With the optional request_id (the device's
// one-off id), a request sent again answers with the drug as it is, without taking the stock twice.
router.post('/:drugId/dispense', authenticateToken, async (req, res) => {
    const quantity = toPositiveInt(req.body.quantity);
    const requestId = req.body.request_id ?? null;
    if (!quantity) {
        return res.status(400).json({ error: 'quantity must be a positive integer' });
    }
    if (requestId !== null && !isRequestId(requestId)) {
        return res.status(400).json({ error: 'request_id must be 8 to 64 letters, digits, - or _.' });
    }

    await inTransaction(res, 'dispensing drug', async (client) => {
        const drug = await lockDrug(client, req.params.drugId);
        if (!drug) return { status: 404, body: { error: 'Drug not found' } };
        // Checked under the drug's lock, so a repeat sent at the same moment waits and sees the first.
        if (requestId) {
            const earlier = await client.query('SELECT 1 FROM pharmacy_dispenses WHERE request_id = $1', [requestId]);
            if (earlier.rows.length) return { status: 200, body: { ...drug, repeated: true } };
        }
        if (drug.available_count < quantity) {
            return {
                status: 409,
                body: {
                    error: `Only ${Math.max(drug.available_count, 0)} available` +
                        (drug.reserved_count ? ` (${drug.reserved_count} reserved for prescriptions).` : '.') +
                        ' Another device may have used it.',
                    stock_count: drug.stock_count,
                    available_count: drug.available_count,
                },
            };
        }
        const { rows } = await client.query(
            `UPDATE pharmacy SET stock_count = stock_count - $1, last_updated_at = NOW(), last_updated_by = $2
             WHERE id = $3 RETURNING *`,
            [quantity, req.user.id, req.params.drugId]
        );
        await client.query(
            'INSERT INTO pharmacy_dispenses (request_id, drug_id, drug_name, quantity, unit, dispensed_by) VALUES ($1, $2, $3, $4, $5, $6)',
            [requestId, drug.id, drug.drug_name, quantity, drug.unit, req.user.id]
        );
        return {
            status: 200,
            body: { ...rows[0], reserved_count: drug.reserved_count, available_count: rows[0].stock_count - drug.reserved_count },
        };
    });
});

// PATCH an existing drug's name
router.patch('/:drugId/name', authenticateToken, async (req, res) => {
    const { drugId } = req.params;
    const { drug_name } = req.body;
    const last_updated_by = req.user.id;

    if (typeof drug_name !== 'string' || !drug_name.trim()) {
        return res.status(400).json({ error: 'drug_name is required' });
    }

    try {
        const query = `
            UPDATE pharmacy
            SET drug_name = $1, last_updated_at = NOW(), last_updated_by = $2
            WHERE id = $3
            RETURNING *;
        `;
        const { rows, rowCount } = await db.query(query, [drug_name.trim(), last_updated_by, drugId]);

        if (rowCount === 0) {
            return res.status(404).json({ error: 'Drug not found' });
        }

        res.status(200).json(rows[0]);
    } catch (err) {
        if (err.code === '23505') {
            return res.status(409).json({ error: 'A drug with this name is already in the pharmacy.' });
        }
        console.error('Error updating drug name:', err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
});

// Sets one column of a drug from a validated value and answers with the drug and its counts.
async function updateDrugField(req, res, column, value, label) {
    try {
        const { rows } = await db.query(
            `UPDATE pharmacy p SET ${column} = $1, last_updated_at = NOW(), last_updated_by = $2
             WHERE p.id = $3
             RETURNING p.*, ${RESERVED_SQL} AS reserved_count, p.stock_count - ${RESERVED_SQL} AS available_count`,
            [value, req.user.id, req.params.drugId]
        );
        if (!rows.length) return res.status(404).json({ error: 'Drug not found' });
        res.status(200).json(rows[0]);
    } catch (err) {
        console.error(`Error updating drug ${label}:`, err);
        res.status(500).json({ error: 'Internal Server Error' });
    }
}

// PATCH a drug's unit. Its stock number stays as it is; prescriptions and dispenses keep the unit
// they were made in.
router.patch('/:drugId/unit', authenticateToken, async (req, res) => {
    if (!isUnit(req.body.unit)) return res.status(400).json({ error: UNIT_ERROR });
    await updateDrugField(req, res, 'unit', req.body.unit, 'unit');
});

// PATCH a drug's total stock level (the 100% mark for the stock badge), by hand.
router.patch('/:drugId/stock-level', authenticateToken, async (req, res) => {
    const level = toPositiveInt(req.body.total_stock_level);
    if (!level) return res.status(400).json({ error: 'total_stock_level must be a positive whole number' });
    await updateDrugField(req, res, 'total_stock_level', level, 'stock level');
});

const { requireRole } = require('../routes/auth');

// DELETE a drug from the pharmacy
router.delete('/:drugId', authenticateToken, requireRole(['admin']), async (req, res) => {
    const { drugId } = req.params;

    await inTransaction(res, 'deleting drug', async (client) => {
        const drug = await lockDrug(client, drugId);
        if (!drug) return { status: 404, body: { error: 'Drug not found' } };
        // Deleting it would silently drop the stock those prescriptions are waiting for.
        if (drug.reserved_count > 0) {
            return {
                status: 409,
                body: { error: `${drug.drug_name} has pending prescriptions. Dispense or cancel them before removing it.` },
            };
        }
        await client.query('DELETE FROM pharmacy WHERE id = $1', [drugId]);
        return { status: 204 };
    });
});


module.exports = router;
