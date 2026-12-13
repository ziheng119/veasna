// Clinic database connections start in the host's time zone (config/db.js), so SQL's NOW() and
// CURRENT_DATE agree with the host's clock even when PostgreSQL was installed with another zone.
const loadDb = (env) => {
  const saved = { ...process.env };
  Object.assign(process.env, env);
  if (env.DATABASE_URL === undefined) delete process.env.DATABASE_URL;
  let config;
  jest.isolateModules(() => {
    jest.doMock('pg', () => ({
      Pool: jest.fn(function Pool(options) { config = options; this.on = jest.fn(); this.query = jest.fn(); }),
      types: { setTypeParser: jest.fn(), builtins: { DATE: 1082 } },
    }));
    const db = require('../config/db');
    config = { ...config, zone: db.HOST_TIME_ZONE };
  });
  process.env = saved;
  return config;
};

test("the clinic host's connections use the host's time zone", () => {
  const config = loadDb({ DB_HOST: '127.0.0.1', DB_NAME: 'veasna' });
  expect(config.zone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  expect(config.options).toBe(`-c TimeZone=${config.zone}`);
});

test('a hosted DATABASE_URL is left as it is', () => {
  const config = loadDb({ DATABASE_URL: 'postgres://user:pass@example.invalid/db' });
  expect(config.connectionString).toBe('postgres://user:pass@example.invalid/db');
  expect(config.options).toBeUndefined();
});
