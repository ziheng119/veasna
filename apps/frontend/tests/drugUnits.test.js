// Drug units (pills, bottles, tubes, inhalers, sachets) and stock levels in the pharmacy screens.
const React = require('react');
const { act, create } = require('react-test-renderer');
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../src/stores/useUserStore', () => ({ useUserStore: selector => selector({ user: { token: 't', role: 'admin' } }) }));
let lists = { drugs: [], prescriptions: [] };
let liveCall = 0;
// PrescriptionPanel loads the drugs first, then the visit's prescriptions, on every render.
jest.mock('../src/hooks/useLiveList', () => ({
  useLiveList: () => ({ data: liveCall++ % 2 === 0 ? lists.drugs : lists.prescriptions, refresh: jest.fn(), loaded: true }),
}));
const { formatQuantity, unitWord, stockLevel, stockPercent, stockByUnitParts, DRUG_UNITS } = require('../src/constants/drugUnits');
const { sortDrugs } = require('../src/lib/drugSort');
const { StockStatusBadge } = require('../src/components/pharmacy/StockStatusBadge');
const { AddDrugSidebar } = require('../src/components/pharmacy/AddDrugSidebar');
const { DashboardStats } = require('../src/components/pharmacy/DashboardStats');
const PrescriptionPanel = require('../src/components/doctors-consultation/PrescriptionPanel').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const text = node => (typeof node === 'string' ? node : (node.children || []).map(text).join(''));
const render = async element => { let r; await act(async () => { r = create(element); }); return r; };

describe('units and stock levels', () => {
  test('the units, and quantities read "1 pill" / "20 pills", or just the number without a unit', () => {
    expect(DRUG_UNITS.map(u => u.id)).toEqual(['pills', 'bottles', 'tubes', 'inhalers', 'sachets']);
    expect(formatQuantity(1, 'pills')).toBe('1 pill');
    expect(formatQuantity(20, 'pills')).toBe('20 pills');
    expect(formatQuantity(0, 'bottles')).toBe('0 bottles');
    expect(formatQuantity(1, 'sachets')).toBe('1 sachet');
    expect(formatQuantity(20, null)).toBe('20');
    expect(unitWord(3, 'inhalers')).toBe('inhalers');
    expect(unitWord(3, undefined)).toBe('');
  });

  test('bands: out at 0, Low up to 25%, Medium up to 50%, In stock above', () => {
    expect(stockLevel(0, 100)).toBe('out');
    expect(stockLevel(-2, 100)).toBe('out');
    expect(stockLevel(1, 100)).toBe('low');
    expect(stockLevel(25, 100)).toBe('low');
    expect(stockLevel(26, 100)).toBe('medium');
    expect(stockLevel(50, 100)).toBe('medium');
    expect(stockLevel(51, 100)).toBe('ok');
    expect(stockLevel(700, 500)).toBe('ok'); // restocked above the level
  });

  test('without a total stock level, 20 or fewer is Low and there is no Medium', () => {
    expect(stockLevel(0, null)).toBe('out');
    expect(stockLevel(20, null)).toBe('low');
    expect(stockLevel(21, undefined)).toBe('ok');
    expect(stockPercent(21, null)).toBeNull();
    expect(stockPercent(140, 500)).toBe(28);
    expect(stockPercent(-3, 500)).toBe(0);
  });

  test('stock totals by unit, in the units\' order, with drugs without a unit last', () => {
    expect(stockByUnitParts([{ unit: 'bottles', total: 60 }, { unit: null, total: 7 }, { unit: 'pills', total: 5000 }, { unit: 'tubes', total: 0 }]))
      .toEqual(['5000 pills', '60 bottles', '7 without a unit']);
  });

  test('Status sorts Out of stock, Low, Medium, In stock, then by how full', () => {
    const drug = (id, available, total_stock_level) => ({ id, drug_name: `D${id}`, stock_count: available, available_count: available, total_stock_level, last_updated_at: '' });
    const list = [drug(1, 90, 100), drug(2, 40, 100), drug(3, 0, 100), drug(4, 10, 100), drug(5, 30, 100), drug(6, 15, null)];
    expect(sortDrugs(list, { key: 'status', direction: 'asc' }).map(d => d.id)).toEqual([3, 4, 6, 5, 2, 1]);
  });
});

test('the badge: Out of stock and Low red, Medium amber, In stock green', async () => {
  const badge = async props => (await render(React.createElement(StockStatusBadge, props))).root.findByProps({ 'data-slot': 'badge' });
  const read = async props => { const b = await badge(props); return [text(b), b.props.className.match(/bg-[a-z-]+/)?.[0]]; };
  const out = await read({ count: 0, totalStockLevel: 100 });
  const low = await read({ count: 25, totalStockLevel: 100 });
  const medium = await read({ count: 50, totalStockLevel: 100 });
  const ok = await read({ count: 80, totalStockLevel: 100 });
  expect([out[0], low[0], medium[0], ok[0]]).toEqual(['Out of Stock', 'Low Stock', 'Medium Stock', 'In Stock']);
  expect(low[1]).toBe(out[1]);
  expect(new Set([out[1], medium[1], ok[1]]).size).toBe(3);
  expect((await read({ count: 20 }))[0]).toBe('Low Stock');
});

describe('adding a drug', () => {
  const fill = async (root, { name, unit, count }) => {
    const input = id => root.find(n => n.props.id === id && (n.type === 'input' || n.type === 'select'));
    await act(async () => input('drugName').props.onChange({ target: { value: name } }));
    if (unit) await act(async () => input('drugUnit').props.onChange({ target: { value: unit } }));
    if (count !== undefined) await act(async () => input('stockCount').props.onChange({ target: { value: String(count) } }));
    await act(async () => root.findByType('form').props.onSubmit({ preventDefault() {} }));
  };

  test('needs a unit, offered as the five units', async () => {
    const onSubmit = jest.fn();
    const { root } = await render(React.createElement(AddDrugSidebar, { onSubmit }));
    const select = root.find(n => n.type === 'select' && n.props.id === 'drugUnit');
    expect(select.props.required).toBe(true);
    expect(select.findAllByType('option').filter(o => !o.props.disabled).map(o => o.props.value))
      .toEqual(['pills', 'bottles', 'tubes', 'inhalers', 'sachets']);
    await fill(root, { name: 'Paracetamol 500mg', count: 100 });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  test('sends the unit, and the stock label names it', async () => {
    const onSubmit = jest.fn();
    const { root } = await render(React.createElement(AddDrugSidebar, { onSubmit }));
    await act(async () => root.find(n => n.props.id === 'drugUnit' && n.type === 'select').props.onChange({ target: { value: 'bottles' } }));
    expect(text(root.find(n => n.type === 'label' && n.props.htmlFor === 'stockCount'))).toBe('Initial Stock Count (bottles)');
    await fill(root, { name: ' Panol syrup ', count: 60 });
    expect(onSubmit).toHaveBeenCalledWith({ drug_name: 'Panol syrup', stock_count: 60, unit: 'bottles' });
  });
});

test('the Pharmacy dashboard splits total stock by unit and counts Medium stock', async () => {
  const { root } = await render(React.createElement(DashboardStats, { stats: {
    total_medications: 70, total_stock: 5067, total_reserved: 0, out_of_stock: 1, low_stock: 2, medium_stock: 3,
    stock_by_unit: [{ unit: 'pills', total: 5000 }, { unit: 'bottles', total: 60 }, { unit: null, total: 7 }],
  } }));
  const list = root.find(n => n.props['aria-label'] === 'Total stock by unit');
  expect(list.findAllByType('li').map(text)).toEqual(['5000 pills', '60 bottles', '7 without a unit']);
  expect(text(root)).toContain('Medium stock3');
  expect(text(root)).toContain('Low stock2');
});

describe('prescribing at Consult', () => {
  beforeEach(() => {
    liveCall = 0;
    lists = {
      drugs: [{ id: 1, drug_name: 'Paracetamol 500mg', stock_count: 300, available_count: 280, reserved_count: 20, unit: 'pills', total_stock_level: 300, last_updated_at: '' }],
      prescriptions: [
        { id: 7, visit_id: 3, drug_id: 1, drug_name: 'Paracetamol 500mg', quantity: 20, unit: 'pills', instructions: '', status: 'pending' },
        { id: 8, visit_id: 3, drug_id: null, drug_name: 'Old syrup', quantity: 2, unit: null, instructions: '', status: 'dispensed' },
      ],
    };
  });

  test('the drug search and the prescribed list show the unit', async () => {
    const { root } = await render(React.createElement(PrescriptionPanel, { visitId: 3 }));
    const list = root.find(n => n.props['aria-label'] === 'Prescribed this visit');
    expect(text(list)).toContain('20 pills × Paracetamol 500mg');
    expect(text(list)).toContain('2 × Old syrup');
    const search = root.find(n => n.props['aria-label'] === 'Search drugs in the pharmacy' && n.props.role === 'combobox');
    await act(async () => search.props.onFocus());
    expect(text(root.find(n => n.props.role === 'listbox'))).toContain('280 pills available');
  });

  test('the quantity is in the chosen drug\'s unit, whole numbers only', async () => {
    const { root } = await render(React.createElement(PrescriptionPanel, { visitId: 3 }));
    const search = root.find(n => n.props['aria-label'] === 'Search drugs in the pharmacy' && n.props.role === 'combobox');
    await act(async () => search.props.onFocus());
    const option = root.find(n => n.props.role === 'listbox').findByType('button');
    await act(async () => option.props.onMouseDown({ preventDefault() {} }));
    const qty = root.find(n => n.props['aria-label'] === 'Quantity in pills' && n.props.type === 'number');
    expect(qty.props.step).toBe(1);
    await act(async () => qty.props.onChange({ target: { value: '1' } }));
    expect(text(root)).toContain('pill');
    expect(text(root)).toContain('280 pills of Paracetamol 500mg available');
    const prescribe = () => root.findAllByType('button').find(b => text(b) === 'Prescribe');
    await act(async () => root.find(n => n.props['aria-label'] === 'Quantity in pills' && n.props.type === 'number').props.onChange({ target: { value: '1.5' } }));
    expect(prescribe().props.disabled).toBe(true);
  });
});
