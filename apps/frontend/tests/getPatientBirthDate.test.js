// lib/api/patients/getPatient.ts: an unknown date of birth comes back as "", never as "N/A".
jest.mock('../src/stores/useUserStore', () => ({ useUserStore: { getState: () => ({ user: { token: 't' } }) } }));
const reply = { current: null };
jest.mock('../src/lib/api/request', () => ({
  apiFetch: jest.fn(async () => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => reply.current })),
}));
const { getPatient } = require('../src/lib/api/patients/getPatient');

test('a missing date of birth is empty, so letters and summaries leave it out', async () => {
  reply.current = { id: 501, english_name: 'No Date', date_of_birth: null };
  expect((await getPatient(501)).date_of_birth).toBe('');
});

test('a date of birth is kept as the date', async () => {
  reply.current = { id: 502, english_name: 'Has Date', date_of_birth: '1985-03-05' };
  expect((await getPatient(502)).date_of_birth).toBe('1985-03-05');
});
