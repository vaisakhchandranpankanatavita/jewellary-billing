import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import * as billing from '../src/billing.js';

test('pricing, GST, old gold, interest and dates', () => {
  const line = billing.priceLine(
    { net_mg: 10000, wastage_bp: 800, making_type: 'percent', making_value: 1000, stone_paise: 50000 }, 1000000);
  assert.deepEqual(line, { metal: 10000000, wastage: 800000, making: 1000000, stone: 50000, amount: 11850000 });
  const sums = billing.totals([11050000], 50000, false);
  assert.equal(sums.cgst + sums.sgst, 330000);
  assert.equal(sums.total, 11330000);
  assert.equal(billing.totals([11050000], 0, true).igst, 331500);
  assert.throws(() => billing.totals([100], 200, false), RangeError);
  assert.equal(billing.oldGoldValue(1000, 9990, 99900), 99900);
  assert.equal(billing.interestFor(10000000, 150, 30), 150000);
  assert.equal(billing.ratesFromSpot('gold', billing.GRAMS_PER_TROY_OUNCE * 999, 0)['22K'], 91600);
  assert.deepEqual(Object.keys(billing.ratesFromSpot('silver', 3000, 0)), ['S999', 'S925']);
  assert.equal(billing.financialYear(new Date('2026-03-31T12:00:00Z')), '2025-26');
  assert.equal(billing.financialYear(new Date('2026-03-31T19:00:00Z')), '2026-27');
});

test('secure cookie option marks sign-in cookies Secure', async (t) => {
  const server = createApp(openDb(':memory:'), { secureCookies: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'owner', password: 'test-password-123' }),
  });

  assert.equal(response.status, 200);
  assert.match(response.headers.get('set-cookie'), /; Secure(?:;|$)/);
});

test('videos can be sent in parts, which iPhones need to play them', async (t) => {
  const server = createApp(openDb(':memory:'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const get = (range) => fetch(`http://127.0.0.1:${server.address().port}/media/billing-demo.mp4`, { headers: range ? { range } : {} });

  const whole = Buffer.from(await (await get()).arrayBuffer());
  const first = await get('bytes=0-1');
  assert.equal(first.status, 206);
  assert.equal(first.headers.get('content-range'), `bytes 0-1/${whole.length}`);
  assert.equal((await first.arrayBuffer()).byteLength, 2);
  const rest = await get('bytes=100-');
  assert.deepEqual(Buffer.from(await rest.arrayBuffer()), whole.subarray(100));
  assert.equal((await get(`bytes=${whole.length}-`)).status, 200);
});

test('the whole shop flow keeps balanced, permanent books', async (t) => {
  const db = openDb(':memory:');
  let clock = new Date('2026-12-01T10:00:00Z');
  const server = createApp(db, {
    getSpot: async () => ({ gold: 332815, silver: 5200, updatedAt: '2026-12-01T00:00:00Z', source: 'stub' }),
    now: () => clock,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  function client() {
    let cookie = '';
    return async (path, body, type = 'application/json') => {
      const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { cookie, ...(body === undefined ? {} : { 'content-type': type }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      const isJson = response.headers.get('content-type')?.includes('json');
      return { status: response.status, data: isJson ? await response.json() : await response.text() };
    };
  }
  const admin = client();
  const staff = client();
  const secret = randomBytes(12).toString('hex'); // throwaway test password
  const ok = async (request) => {
    const result = await request;
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  };
  const fails = async (request, status, pattern) => {
    const result = await request;
    assert.equal(result.status, status, JSON.stringify(result.data));
    if (pattern) assert.match(result.data.error, pattern);
  };

  // logins and rates
  await fails(client()('/api/items'), 401);
  await ok(admin('/api/setup', { username: 'owner', password: secret }));
  await fails(client()('/api/setup', { username: 'x', password: secret }), 403);
  await ok(admin('/api/users', { username: 'counter', password: secret, role: 'staff' }));
  await ok(staff('/api/login', { username: 'counter', password: secret }));
  const live = await ok(staff('/api/rates/live?premium=0&silverPremium=0'));
  assert.ok(live.rates.S925 > 0);
  await fails(staff('/api/rates', { rates: live.rates }), 403);
  await ok(admin('/api/rates', { rates: { '24K': 10900, '22K': 10000, S925: 200 } }));

  // purchases and stock
  const { id: supplierId } = await ok(admin('/api/suppliers', { name: 'Bullion Co' }));
  const { id: purchaseId } = await ok(admin('/api/purchases',
    { supplierId, billNo: 'B1', billDate: '2026-12-01', taxable: 80000, gst: 2400, paid: 20000, mode: 'Bank transfer' }));
  const item = (tag, extra = {}) => ({ tag, name: 'Ring', category: 'Ring', purity: '22K', grossWeight: 5.2, netWeight: 5,
    wastage: 0, makingType: 'per_gram', makingValue: 500, cost: 40000, source: 'purchase', purchaseId, ...extra });
  await fails(staff('/api/items', item('R1')), 403);
  await fails(admin('/api/items', item('R1'), 'text/plain'), 415);
  const { id: ring } = await ok(admin('/api/items', item('R1')));
  const { id: ring2 } = await ok(admin('/api/items', item('R2')));
  await fails(admin('/api/items', item('R3')), 400, /exceed/);
  const { id: big } = await ok(admin('/api/items', item('N1',
    { name: 'Necklace', source: 'opening', grossWeight: 30, netWeight: 30, cost: 250000 })));
  assert.equal((await ok(staff('/api/items'))).items[0].cost_paise, undefined);

  // order with advance, then a sale with old gold, advance and part payment
  const customer = { name: '=HYPERLINK("x")', phone: '9000000001' };
  const { id: orderId } = await ok(staff('/api/orders', { ...customer, description: 'Ring', purity: '22K',
    dueDate: '2026-12-10', advance: 5000, mode: 'UPI' }));
  const oldGold = [{ description: 'Old chain', grossWeight: 2, netWeight: 2, purity: 90 }];
  const quote = await ok(staff('/api/quote', { itemIds: [ring], oldGold }));
  assert.equal(quote.total, 5407500);
  assert.ok(quote.oldGoldTotal > 1900000);
  const bill = { itemIds: [ring], oldGold, customer, orderId, expectedTotal: quote.total,
    payments: [{ mode: 'Cash', amount: 10000 }] };
  await fails(staff('/api/invoices', { ...bill, expectedTotal: 1 }), 409);
  const saved = await ok(staff('/api/invoices', bill));
  assert.equal(saved.number, 'INV/2026-27/0001');
  assert.equal(saved.due, quote.total - quote.oldGoldTotal - 500000 - 1000000);
  await fails(staff('/api/invoices', bill), 409);
  await fails(staff(`/api/invoices/${saved.id}/payments`, { mode: 'Cash', amount: 999999 }), 400, /more than/);
  await ok(staff(`/api/invoices/${saved.id}/payments`, { mode: 'Card', amount: 100 }));

  // identity and cash limits
  const bigQuote = await ok(staff('/api/quote', { itemIds: [big] }));
  const bigBill = { itemIds: [big], customer: { name: 'Buyer', phone: '9000000002' }, expectedTotal: bigQuote.total };
  await fails(staff('/api/invoices', bigBill), 400, /PAN/);
  await fails(staff('/api/invoices', { ...bigBill, customer: { ...bigBill.customer, pan: 'ABCDE1234F' },
    payments: [{ mode: 'Cash', amount: 200000 }] }), 400, /Cash/);

  // cancellation keeps the record and never reuses the number
  await fails(staff(`/api/invoices/${saved.id}/cancel`, { reason: 'x' }), 403);
  await ok(admin(`/api/invoices/${saved.id}/cancel`, { reason: 'Wrong item' }));
  assert.equal((await ok(staff('/api/orders'))).rows[0].status, 'ready');
  assert.throws(() => db.exec('DELETE FROM invoices'), /permanent/);
  assert.throws(() => db.exec('UPDATE journal_lines SET debit = 0'), /permanent/);
  const again = await ok(staff('/api/invoices', { ...bill, payments: [] }));
  assert.equal(again.number, 'INV/2026-27/0002');

  // estimates take no money and move no stock
  await ok(staff('/api/estimates', { itemIds: [ring2], customer }));
  assert.ok((await ok(staff('/api/items'))).items.some((i) => i.id === ring2));

  // savings scheme redeemed against a bill
  const { id: schemeId } = await ok(staff('/api/schemes', { ...customer, monthly: 1000, months: 2, bonus: 500, mode: 'UPI' }));
  await ok(staff(`/api/schemes/${schemeId}/collect`, { mode: 'UPI' }));
  await fails(staff(`/api/schemes/${schemeId}/collect`, { mode: 'UPI' }), 409);
  await fails(staff('/api/schemes', { ...customer, monthly: 1000, months: 24, mode: 'UPI' }), 400);
  const q2 = await ok(staff('/api/quote', { itemIds: [ring2] }));
  const redeemed = await ok(staff('/api/invoices',
    { itemIds: [ring2], customer, schemeId, expectedTotal: q2.total, payments: [] }));
  assert.equal(redeemed.paid, 250000);

  // repair raises a service invoice
  const { id: repairId } = await ok(staff('/api/repairs',
    { ...customer, article: 'Bangle', weight: 10, work: 'Solder', charge: 500, dueDate: '2026-12-05' }));
  const delivered = await ok(staff(`/api/repairs/${repairId}/deliver`, { charge: 500, mode: 'Cash' }));
  assert.equal((await ok(staff(`/api/invoices/${delivered.invoiceId}`))).total, 59000);

  // karigar metal and labour
  const { id: karigarId } = await ok(admin('/api/karigars', { name: 'Ravi' }));
  await ok(admin(`/api/karigars/${karigarId}/entries`, { type: 'issue', weight: 10, purity: 91.6 }));
  await ok(admin(`/api/karigars/${karigarId}/entries`,
    { type: 'receive', weight: 9.8, purity: 91.6, wastage: 0.1, amount: 1500 }));
  await ok(admin(`/api/karigars/${karigarId}/entries`, { type: 'payment', amount: 1000, mode: 'Cash' }));
  const worker = (await ok(admin('/api/karigars'))).rows[0];
  assert.equal(worker.fine_mg, 92);
  assert.equal(worker.labour_due, 50000);

  // gold loan: limit, interest first, close
  const loan = { name: 'Borrower', phone: '9000000003', address: 'Town', pledge: 'Bangles', purity: '22K',
    grossWeight: 20, netWeight: 20, principal: 160000, interest: 1.5, dueDate: '2027-06-01', mode: 'Bank transfer' };
  await fails(admin('/api/loans', loan), 400, /75%/);
  const { id: loanId } = await ok(admin('/api/loans', { ...loan, principal: 100000 }));
  clock = new Date('2026-12-31T10:00:00Z');
  const paid = await ok(admin(`/api/loans/${loanId}/pay`, { amount: 51500, mode: 'UPI' }));
  assert.deepEqual(paid, { closed: false, interestPaid: 150000, principalPaid: 5000000 });
  assert.equal((await ok(admin(`/api/loans/${loanId}/pay`, { amount: 50000, mode: 'UPI' }))).closed, true);

  // staff, payroll and vouchers
  const users = (await ok(admin('/api/users'))).users;
  const { id: employeeId } = await ok(admin('/api/employees',
    { name: 'Counter', salary: 30000, commission: 1, userId: users[1].id }));
  await ok(admin(`/api/employees/${employeeId}/attendance`, { day: '2026-12-02', status: 'absent' }));
  await ok(admin(`/api/employees/${employeeId}/advance`, { amount: 2000, mode: 'Cash' }));
  const pay = await ok(admin(`/api/employees/${employeeId}/pay?month=2026-12`));
  assert.equal(pay.deduction, 100000);
  assert.ok(pay.commission > 0);
  await ok(admin(`/api/employees/${employeeId}/pay`, { month: '2026-12', recovery: 2000, mode: 'Bank transfer' }));
  await fails(admin(`/api/employees/${employeeId}/pay`, { month: '2026-12', mode: 'Cash' }), 409);
  await ok(admin('/api/vouchers', { kind: 'expense', account: '5500', amount: 100, memo: 'Rent', mode: 'Cash' }));
  const voucher = (await ok(admin('/api/vouchers'))).rows[0];
  await ok(admin(`/api/vouchers/${voucher.id}/reverse`, {}));
  await fails(admin(`/api/vouchers/${voucher.id}/reverse`, {}), 409);

  // stock check finds what is missing
  const check = await ok(admin('/api/stock-checks', { branchId: 1 }));
  await fails(staff(`/api/stock-checks/${check.id}/scan`, { tag: 'R2' }), 409);
  assert.equal((await ok(admin(`/api/stock-checks/${check.id}/close`, {}))).pending[0].tag, 'N1');
  await ok(admin(`/api/items/${big}/remove`, { reason: 'Lost' }));

  // every report builds, the books balance, and staff cannot read them
  const range = 'from=2026-12-01&to=2026-12-31';
  await fails(staff(`/api/reports/sales?${range}`), 403);
  const report = {};
  for (const name of ['sales', 'gst', 'purchases', 'collections', 'oldgold', 'stock', 'dues', 'daybook', 'trial', 'pnl', 'balancesheet']) {
    report[name] = await ok(admin(`/api/reports/${name}?${range}`));
  }
  assert.equal(report.trial.summary[0][1], report.trial.summary[1][1]);
  assert.equal(report.balancesheet.summary[0][1], report.balancesheet.summary[1][1]);
  const csv = await ok(admin(`/api/reports/sales?${range}&format=csv`));
  assert.match(csv, /Cancelled: Wrong item/);
  assert.match(csv, /"'=HYPERLINK/);
  await ok(staff('/api/dashboard'));
  await ok(admin('/api/customers/1'));
  assert.ok((await ok(admin('/api/activity'))).rows.length > 20);
  assert.equal((await admin('/api/backup')).status, 200);

  await ok(admin(`/api/users/${users[1].id}/active`, { active: false }));
  await fails(staff('/api/items'), 401);
});
