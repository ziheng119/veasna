let mockUser = { role: 'admin', token: 'token' };
jest.mock('../src/stores/useUserStore', () => ({ useUserStore: selector => selector({ user: mockUser }) }));
jest.mock('../src/lib/api/request', () => ({ apiFetch: jest.fn(), readError: jest.fn(async (res, fallback) => res.error ?? fallback) }));
jest.mock('../src/components/analytics/exportCsv', () => ({ downloadFile: jest.fn() }));
jest.mock('react-hot-toast', () => {
  const toast = jest.fn();
  toast.success = jest.fn();
  toast.error = jest.fn();
  return { __esModule: true, default: toast };
});
const React = require('react');
const { act, create } = require('react-test-renderer');
const toast = require('react-hot-toast').default;
const { apiFetch } = require('../src/lib/api/request');
const { downloadFile } = require('../src/components/analytics/exportCsv');
const { hostToday } = require('../src/stores/useHostClockStore');
const DownloadStockButton = require('../src/components/pharmacy/DownloadStockButton').default;
global.IS_REACT_ACT_ENVIRONMENT = true;

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// A zip file starts "PK\3\4"; anything else is not a workbook.
const reply = (status, bytes = [0x50, 0x4b, 0x03, 0x04, 0], type = XLSX) =>
  ({ ok: status < 400, status, blob: async () => new Blob([new Uint8Array(bytes)], { type }) });

async function click() {
  let renderer;
  await act(async () => { renderer = create(React.createElement(DownloadStockButton)); });
  await act(async () => renderer.root.findByType('button').props.onClick());
  return renderer;
}

beforeEach(() => { jest.clearAllMocks(); mockUser = { role: 'admin', token: 'token' }; });

test('downloads the stock workbook from the host', async () => {
  apiFetch.mockResolvedValue(reply(200));
  await click();
  expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/export\/pharmacy$/),
    expect.objectContaining({ cache: 'no-store', headers: { Authorization: 'Bearer token' } }));
  expect(downloadFile).toHaveBeenCalledWith(expect.any(Blob), `veasna-pharmacy-stock-${hostToday()}.xlsx`);
  expect(toast.success).toHaveBeenCalledWith('Pharmacy stock workbook ready.');
});

test('an empty pharmacy, a refusal and a file that is not a workbook are each explained', async () => {
  apiFetch.mockResolvedValue(reply(204));
  await click();
  expect(toast).toHaveBeenCalledWith('There are no drugs in the pharmacy yet.');

  apiFetch.mockResolvedValue({ ...reply(403), error: 'You need the Print and download permission.' });
  await click();
  expect(toast.error).toHaveBeenLastCalledWith('You need the Print and download permission.');

  apiFetch.mockResolvedValue(reply(200, [0x3c, 0x68, 0x74, 0x6d], 'text/html'));
  await click();
  expect(toast.error).toHaveBeenLastCalledWith('The host returned an invalid Excel file. Please try again.');
  expect(downloadFile).not.toHaveBeenCalled();
});

test('the button is shown only with the Print and download permission', async () => {
  mockUser = { role: 'user', token: 'token', permissions: ['pharmacy'] };
  let renderer;
  await act(async () => { renderer = create(React.createElement(DownloadStockButton)); });
  expect(renderer.toJSON()).toBeNull();
  mockUser = { role: 'user', token: 'token', permissions: ['print'] };
  await act(async () => { renderer = create(React.createElement(DownloadStockButton)); });
  expect(renderer.root.findByType('button')).toBeDefined();
});
