// WhatsApp messages to store customers. The keys are read when the app loads, so this file sets test ones first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { openDb } from '../src/db.js';

process.env.WA_TOKEN = 'test-token';
process.env.WA_PHONE_ID = '1';
const { createApp } = await import('../src/app.js');

async function shop(t) {
  const db = openDb(':memory:');
  const server = createApp(db);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const real = globalThis.fetch;
  let cookie = '';
  const call = async (path, body) => {
    const response = await real(`http://127.0.0.1:${server.address().port}${path}`, body === undefined ? { headers: { cookie } }
      : { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return { status: response.status, data: await response.json() };
  };
  await call('/api/setup', { username: 'owner', password: randomBytes(12).toString('hex') });

  const now = new Date().toISOString();
  const customer = (phone, name, agreed = 1) => Number(db.prepare(
    'INSERT INTO sf_customers (phone, name, whatsapp_opt_in, created_at) VALUES (?,?,?,?)').run(phone, name, agreed, now).lastInsertRowid);
  const scheme = (number, who, paidAt = [], months = 11) => {
    const id = Number(db.prepare(`INSERT INTO sf_online_schemes (number, customer_id, monthly, months, start_date, created_at)
      VALUES (?,?,100000,?,'2026-01-01',?)`).run(number, who, months, now).lastInsertRowid);
    for (const at of paidAt) db.prepare('INSERT INTO sf_scheme_installments (online_scheme_id, amount, created_at) VALUES (?,100000,?)').run(id, at);
  };
  const asha = customer('9000000001', 'Asha');
  const quiet = customer('9000000002', 'Quiet', 0);
  const binu = customer('9000000003', '');
  const trial = customer('demo-12ab', '');
  const past = '2026-01-05T06:00:00.000Z';
  scheme('S-DUE', asha, [past]);
  scheme('S-PAID', asha, [past, now]);
  scheme('S-FULL', binu, [past], 1);
  scheme('S-QUIET', quiet, [past]);
  scheme('S-TRIAL', trial, [past]);
  return { db, call };
}

test('messages go only to people who agreed, once a day, and failures can be tried again', async (t) => {
  const { db, call } = await shop(t);
  const sent = [];
  let broken = false;
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.match(url, /^https:\/\/graph\.facebook\.com\//);
    const { to, template } = JSON.parse(body);
    if (broken && to === '919000000003') return { ok: false, text: async () => 'refused' };
    sent.push([to, template.name, template.components[0].parameters.map((p) => p.text)]);
    return { ok: true };
  });

  const { data } = await call('/api/sf/admin/schemes');
  assert.deepEqual([data.whatsapp, data.to_remind], [true, 1]);
  assert.deepEqual(data.schemes.map((s) => [s.number, s.count, s.paid, s.due]), [
    ['S-TRIAL', 1, 100000, true], ['S-QUIET', 1, 100000, true], ['S-FULL', 1, 100000, false], ['S-PAID', 2, 200000, false], ['S-DUE', 1, 100000, true]]);
  assert.deepEqual((await call('/api/sf/admin/remind-schemes', {})).data, { sent: 1, failed: 0 });
  assert.deepEqual(sent.splice(0), [['919000000001', 'scheme_due', ['Asha', 'S-DUE', '₹1,000']]]);
  assert.deepEqual((await call('/api/sf/admin/remind-schemes', {})).data, { sent: 0, failed: 0 });

  db.prepare("INSERT INTO rates (purity, paise_per_gram, source, created_at, created_by) VALUES ('18K', 700000, 'old', '2020-01-01T00:00:00.000Z', 1)").run();
  assert.equal((await call('/api/sf/admin/notify-rates')).data.saved_today, false);
  assert.equal((await call('/api/sf/admin/notify-rates', {})).status, 409);
  await call('/api/rates', { rates: { '22K': 9000 } });
  broken = true;
  assert.deepEqual((await call('/api/sf/admin/notify-rates', {})).data, { sent: 1, failed: 1 });
  broken = false;
  assert.equal((await call('/api/sf/admin/notify-rates')).data.to_send, 1);
  assert.deepEqual((await call('/api/sf/admin/notify-rates', {})).data, { sent: 1, failed: 0 });
  assert.deepEqual(sent.map(([to, , [, rates]]) => [to, rates]), [['919000000001', '22K: ₹9,000/g'], ['919000000003', '22K: ₹9,000/g']]);
});
