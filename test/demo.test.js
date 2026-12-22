import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { DEMO_LOGINS, seedDemo, seedStorefront } from '../src/demo/seed.js';

async function start(options) {
  const db = openDb(':memory:');
  const server = createApp(db, options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { db, server, base: `http://127.0.0.1:${server.address().port}` };
}

test('demo data loads, both logins work and the books balance', async (t) => {
  const clock = { daysAgo: 0 };
  const { db, server, base } = await start({
    demoLogins: DEMO_LOGINS, now: () => new Date(Date.now() - clock.daysAgo * 86400000),
  });
  t.after(() => server.close());
  await seedDemo(base, clock);
  await seedStorefront(base);
  await seedStorefront(base); // a restart must not add the pieces twice
  const store = await (await fetch(`${base}/api/sf/products`)).json();
  assert.equal(store.products.length, 11);
  assert.ok(store.products.every((p) => p.pricing.total_price > 0));
  for (const { username, password, role } of DEMO_LOGINS) {
    const response = await fetch(`${base}/api/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }),
    });
    assert.equal((await response.json()).role, role);
  }
  const sums = db.prepare('SELECT SUM(debit) AS debit, SUM(credit) AS credit FROM journal_lines').get();
  assert.equal(sums.debit, sums.credit);
});

test('the shop server never publishes logins', async (t) => {
  const { server, base } = await start();
  t.after(() => server.close());
  const session = await (await fetch(`${base}/api/session`)).json();
  assert.equal('demoLogins' in session, false);
  assert.equal(session.needsSetup, true);
});
