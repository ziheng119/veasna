// utils/drugUnits.js
// What a drug's stock is counted in (pills, bottles, ...) and the stock-level bands, shared with
// the frontend through shared/drugUnits.json.
const { units, stockLevels } = require('../../../shared/drugUnits.json');

const UNIT_IDS = units.map((unit) => unit.id);
const isUnit = (value) => typeof value === 'string' && UNIT_IDS.includes(value);
const UNIT_ERROR = `unit must be one of: ${UNIT_IDS.join(', ')}`;

// SQL conditions on available stock and the total stock level (both SQL expressions).
// Out of stock at 0; Low up to lowPercent of the level, Medium up to mediumPercent. Without a
// level, 1 to lowCountWithoutLevel is Low and there is no Medium.
function stockBandSql(available, level) {
  const { lowPercent, mediumPercent, lowCountWithoutLevel } = stockLevels;
  const a = `(${available})`, l = `(${level})`;
  return {
    out: `${a} <= 0`,
    low: `${a} > 0 AND (CASE WHEN ${l} IS NULL THEN ${a} <= ${lowCountWithoutLevel}
                          ELSE ${a}::bigint * 100 <= ${l}::bigint * ${lowPercent} END)`,
    medium: `${l} IS NOT NULL AND ${a}::bigint * 100 > ${l}::bigint * ${lowPercent}
             AND ${a}::bigint * 100 <= ${l}::bigint * ${mediumPercent}`,
  };
}

module.exports = { UNIT_IDS, isUnit, UNIT_ERROR, stockBandSql };
