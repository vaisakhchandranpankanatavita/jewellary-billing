import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createPayments } from '../src/storefront/razorpay.js';

const KEY = { keyId: 'rzp_test_fake', keySecret: 'fake-secret' };
const sign = (order, payment, secret = KEY.keySecret) => createHmac('sha256', secret).update(`${order}|${payment}`).digest('hex');

// Stands in for Razorpay: remembers orders and lets a test "pay" them.
function fakeRazorpay() {
  const orders = new Map();
  const payments = new Map();
  const request = async (url, { body }) => {
    const path = url.replace('https://api.razorpay.com/v1', '');
    const sent = body && JSON.parse(body);
    const [, kind, id, extra] = path.split('/');
    let data;
    if (path === '/orders') {
      data = { id: `order_${orders.size + 1}`, ...sent };
      orders.set(data.id, data);
    } else if (kind === 'orders') data = { items: [...payments.values()].filter((p) => p.order_id === id) };
    else {
      data = payments.get(id);
      if (extra === 'capture') data.status = 'captured';
    }
    return { ok: Boolean(data), status: data ? 200 : 404, json: async () => data ?? { error: { description: 'none' } } };
  };
  const pay = (orderId, change = {}) => {
    const id = `pay_${payments.size + 1}`;
    payments.set(id, { id, order_id: orderId, amount: orders.get(orderId).amount, currency: 'INR', status: 'authorized', ...change });
    return { razorpay_order_id: orderId, razorpay_payment_id: id, razorpay_signature: sign(orderId, id) };
  };
  return { request, pay, orders, payments };
}

async function shop(t, options = {}) {
  const db = openDb(':memory:');
  const server = createApp(db, { demoLogins: [], ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    const jar = {};
    return async (path, body, type = 'application/json') => {
      const response = await fetch(base + path, body === undefined ? { headers: { cookie: Object.entries(jar).map((c) => c.join('=')).join('; ') } } : {
        method: 'POST', headers: { cookie: Object.entries(jar).map((c) => c.join('=')).join('; '), 'content-type': type },
        body: type === 'application/json' ? JSON.stringify(body) : body,
      });
      const [name, value] = response.headers.get('set-cookie')?.split(';')[0].split('=') ?? [];
      if (name) jar[name] = value;
      const json = response.headers.get('content-type')?.includes('json');
      return { status: response.status, headers: response.headers, data: json ? await response.json() : Buffer.from(await response.arrayBuffer()) };
    };
  };
  const ok = async (work) => {
    const result = await work;
    assert.equal(result.status, 200, JSON.stringify(result.data));
    return result.data;
  };
  const fails = async (work, status, pattern) => {
    const result = await work;
    assert.equal(result.status, status, JSON.stringify(result.data));
    if (pattern) assert.match(result.data.error, pattern);
  };
  const admin = client();
  await ok(admin('/api/setup', { username: 'owner', password: randomBytes(12).toString('hex') }));
  const customer = async (phone) => {
    const c = client();
    await ok(c('/api/sf/otp/send', { phone }));
    await ok(c('/api/sf/otp/verify', { phone, code: db.prepare('SELECT code FROM sf_otp WHERE phone=?').get(phone).code }));
    return c;
  };
  return { db, client, admin, customer, ok, fails };
}
const PIECE = { name: 'Plain ring', purity: '22K', netWeight: 5, makingType: 'percent', makingValue: 10, active: true };
const HOME = { ship_name: 'Asha', ship_phone: '9000000001', ship_line: '1 Road', ship_city: 'Thrissur', ship_state: 'Kerala', pincode: '680001' };

test('an admin manages store pieces and photos, and staff cannot', async (t) => {
  const { client, admin, ok, fails } = await shop(t);
  const password = randomBytes(12).toString('hex');
  await ok(admin('/api/users', { username: 'counter', password, role: 'staff' }));
  const staff = client();
  await ok(staff('/api/login', { username: 'counter', password }));
  await fails(staff('/api/sf/admin/products', PIECE), 403);
  await fails(staff('/api/sf/admin/products'), 403);

  const { collections } = await ok(admin('/api/sf/admin/collections'));
  const { id } = await ok(admin('/api/sf/admin/products', { ...PIECE, collectionIds: [collections[0].id] }));
  await ok(admin('/api/sf/admin/products', PIECE));
  const visitor = client();
  assert.deepEqual((await ok(visitor('/api/sf/products'))).products.map((p) => p.slug), ['plain-ring-2', 'plain-ring']);
  await fails(admin('/api/sf/admin/products', { ...PIECE, netWeight: 'x' }), 400, /Net weight/);
  await fails(admin('/api/sf/admin/products', { ...PIECE, purity: 'S925' }), 400, /purity/);

  // Editing keeps the address and anything that was not sent.
  await ok(admin(`/api/sf/admin/products/${id}`, { name: 'Wide ring', collectionIds: [collections[1].id] }));
  const [edited] = (await ok(visitor(`/api/sf/products?collection=${collections[1].slug}`))).products;
  assert.deepEqual([edited.name, edited.slug, edited.net_weight, edited.making_value], ['Wide ring', 'plain-ring', 5, 10]);

  const photos = `/api/sf/admin/products/${id}/photos`;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200_000, 7)]);
  await fails(staff(photos, jpeg, 'image/jpeg'), 403);
  await fails(admin(photos, Buffer.from('<script>'), 'image/jpeg'), 400, /JPG or PNG/);
  await fails(admin(photos, jpeg, 'text/plain'), 415);
  await fails(admin(photos, Buffer.alloc(3_000_001), 'image/jpeg'), 413);
  const first = await ok(admin(photos, jpeg, 'image/jpeg'));
  const second = await ok(admin(photos, jpeg, 'image/jpeg'));
  const served = await visitor(first.url);
  assert.equal(served.headers.get('content-type'), 'image/jpeg');
  assert.ok(served.data.equals(jpeg));
  await ok(admin(`${photos}/arrange`, { ids: [second.id] }));
  assert.deepEqual((await ok(visitor(`/api/sf/products/${id}`))).media.map((m) => m.id), [second.id]);
  await fails(visitor(first.url), 404);
  assert.notEqual((await ok(admin(photos, jpeg, 'image/jpeg'))).url, first.url);
});

test('without payment keys nothing can be bought or marked as paid', async (t) => {
  const { db, admin, customer, ok, fails } = await shop(t, { payments: createPayments({ keyId: '', keySecret: '' }) });
  await ok(admin('/api/rates', { rates: { '22K': 9000 } }));
  const { id } = await ok(admin('/api/sf/admin/products', PIECE));
  const buyer = await customer('9000000001');
  assert.equal((await ok(buyer('/api/sf/shop'))).online_payment, false);
  await ok(buyer('/api/sf/cart', { productId: id }));
  await fails(buyer('/api/sf/checkout/init', { ...HOME, fulfillment: 'pickup' }), 503, /not open/);
  db.exec(`INSERT INTO sf_orders (number, customer_id, razorpay_order_id, total, created_at)
           VALUES ('WEB-X', 1, 'order_x', 100, '${new Date().toISOString()}')`);
  const forged = { orderId: 1, razorpay_order_id: 'order_x', razorpay_payment_id: 'pay_1' };
  await fails(buyer('/api/sf/checkout/confirm', { ...forged, razorpay_signature: sign('order_x', 'pay_1', 'unset') }), 400);
  await fails(buyer('/api/sf/checkout/confirm', forged), 400);
});

test('an order is paid once, for the right amount, and reaches the shop', async (t) => {
  const razorpay = fakeRazorpay();
  const { admin, customer, ok, fails } = await shop(t, { payments: createPayments({ ...KEY, request: razorpay.request }) });
  const item = await ok(admin('/api/items', { tag: 'R1', name: 'Ring', category: 'Ring', purity: '22K', grossWeight: 5, netWeight: 5, makingType: 'flat', makingValue: 0 }));
  const { id } = await ok(admin('/api/sf/admin/products', { ...PIECE, itemId: item.id }));
  await fails(admin('/api/sf/admin/products', { ...PIECE, itemId: item.id }), 409);
  const buyer = await customer('9000000001');
  const other = await customer('9000000002');
  await ok(buyer('/api/sf/cart', { productId: id }));
  await ok(buyer('/api/sf/cart', { productId: id })); // a one-off piece stays at one
  const init = (body = {}) => buyer('/api/sf/checkout/init', { ...HOME, ...body });
  await fails(init(), 503, /rate/);
  await ok(admin('/api/rates', { rates: { '22K': 9000 } }));
  await fails(init(), 400, /deliver/);
  await fails(init({ fulfillment: 'ship', ship_line: '' }), 400, /Address/);
  await ok(admin('/api/sf/admin/pincodes', { pincode: '680001', serviceable: true }));

  const order = await ok(init());
  // 5 g at 9,000, 10% making, 3% GST, free delivery above 10,000.
  assert.equal(order.totals.total, 5098500);
  assert.equal(razorpay.orders.get(order.checkout.order_id).amount, 5098500);
  const confirm = (who, answer) => who('/api/sf/checkout/confirm', { orderId: order.orderId, ...answer });
  const paid = razorpay.pay(order.checkout.order_id);
  await fails(confirm(other, paid), 404);
  await fails(confirm(buyer, { ...paid, razorpay_signature: sign('order_9', paid.razorpay_payment_id) }), 400, /verified/);
  await fails(confirm(buyer, { ...paid, razorpay_signature: undefined }), 400, /verified/);
  // A genuine payment for a different order does not count.
  const second = await ok(init());
  await fails(confirm(buyer, razorpay.pay(second.checkout.order_id, { status: 'failed' })), 400, /verified/);
  // Nor does one for a smaller amount.
  await fails(confirm(buyer, razorpay.pay(order.checkout.order_id, { amount: 100 })), 400, /not gone through/);
  assert.equal((await ok(admin('/api/sf/admin/orders'))).orders.length, 1, 'the unreported payment is found');

  const { order: done } = await ok(confirm(buyer, paid));
  assert.deepEqual([done.status, done.payment_status, done.invoice_number, done.cgst + done.sgst, done.igst], ['confirmed', 'paid', 'WINV-0001', 148500, 0]);
  assert.equal(razorpay.payments.get(paid.razorpay_payment_id).status, 'captured');
  assert.equal((await ok(confirm(buyer, paid))).order.invoice_number, 'WINV-0001');
  assert.equal((await ok(buyer('/api/sf/cart'))).items.length, 0);
  assert.equal((await ok(buyer('/api/sf/products'))).products.length, 0, 'the one-off piece has left the store');
  assert.equal((await ok(buyer('/api/sf/orders'))).orders.length, 1, 'the unpaid attempt is not listed');

  const [seen] = (await ok(admin('/api/sf/admin/orders'))).orders;
  assert.equal(seen.pieces, 'Plain ring');
  await fails(admin(`/api/sf/orders/${seen.id}/deliver`, {}), 409);
  await ok(admin(`/api/sf/orders/${seen.id}/dispatch`, { courier: 'Post', trackingId: 'T1' }));
  await ok(admin(`/api/sf/orders/${seen.id}/deliver`, {}));
});

test('pick up needs no address or delivery charge, and large orders need a PAN', async (t) => {
  const razorpay = fakeRazorpay();
  const { admin, customer, ok, fails } = await shop(t, { payments: createPayments({ ...KEY, request: razorpay.request }) });
  await ok(admin('/api/rates', { rates: { '22K': 9000 } }));
  const small = await ok(admin('/api/sf/admin/products', { ...PIECE, netWeight: 0.5 }));
  const large = await ok(admin('/api/sf/admin/products', { ...PIECE, netWeight: 30 }));
  const buyer = await customer('9000000001');
  await ok(buyer('/api/sf/cart', { productId: small.id }));
  const pickup = { fulfillment: 'pickup', ship_name: 'Asha', ship_phone: '9000000001' };
  assert.equal((await ok(buyer('/api/sf/checkout/init', pickup))).totals.shipping, 0);
  await ok(buyer('/api/sf/cart', { productId: large.id }));
  await fails(buyer('/api/sf/checkout/init', pickup), 400, /PAN/);
  await ok(buyer('/api/sf/checkout/init', { ...pickup, pan: 'abcde1234f' }));
  assert.equal((await ok(buyer('/api/sf/me'))).customer.has_pan, true);
});

test('a scheme starts only when its first month is paid', async (t) => {
  const razorpay = fakeRazorpay();
  const { customer, ok, fails } = await shop(t, { payments: createPayments({ ...KEY, request: razorpay.request }) });
  const saver = await customer('9000000001');
  const list = async () => (await ok(saver('/api/sf/schemes'))).schemes;
  await fails(saver('/api/sf/schemes', { monthly: 100, months: 2 }), 400);
  const start = await ok(saver('/api/sf/schemes', { monthly: 1000, months: 2, bonus: 1000 }));
  assert.equal((await list()).length, 0);
  const first = razorpay.pay(start.checkout.order_id);
  await ok(saver('/api/sf/schemes/confirm', first));
  await ok(saver('/api/sf/schemes/confirm', first)); // sent twice, counted once
  const [scheme] = await list();
  assert.deepEqual([scheme.count, scheme.paid, scheme.bonus], [1, 100000, 0]);
  const month2 = await ok(saver(`/api/sf/schemes/${scheme.id}/pay`, {}));
  await fails(saver('/api/sf/schemes/confirm', { ...first, razorpay_order_id: month2.checkout.order_id }), 400, /verified/);
  razorpay.pay(month2.checkout.order_id); // paid, but the page closed before saying so
  assert.equal((await list())[0].count, 2);
  await fails(saver(`/api/sf/schemes/${scheme.id}/pay`, {}), 409);
});

test('only the store page may open the payment window', async (t) => {
  const { client } = await shop(t);
  const policy = async (path) => (await client()(path)).headers.get('content-security-policy');
  assert.match(await policy('/store/'), /script-src 'self' https:\/\/checkout\.razorpay\.com;/);
  assert.equal(await policy('/'), "default-src 'self'");
});

test('trial shopping places an order with no payment and touches no real records', async (t) => {
  const { db, client, ok, fails } = await shop(t);
  await fails(client()('/api/sf/demo/sign-in', {}), 404);

  db.prepare("INSERT INTO settings (key, value) VALUES ('store_demo', '1')").run();
  db.prepare("INSERT INTO rates (purity, paise_per_gram, source, created_at, created_by) VALUES ('22K', 1000000, 'sample', ?, 1)").run(new Date().toISOString());
  const id = Number(db.prepare(`INSERT INTO sf_products (slug, name, metal, purity, gross_weight, net_weight, making_type, making_value, stone_value, active, created_at)
    VALUES ('band', 'Band', 'gold', '22K', 30, 30, 'percent', 10, 0, 1, ?)`).run(new Date().toISOString()).lastInsertRowid);

  const visitor = client();
  await ok(visitor('/api/sf/cart', { productId: id }));
  await ok(visitor('/api/sf/demo/sign-in', {}));
  await ok(visitor('/api/sf/cart', { productId: id }));
  const order = await ok(visitor('/api/sf/checkout/init', {
    fulfillment: 'ship', ship_name: 'Trial', ship_phone: '9000000000', ship_line: '1 Road', ship_city: 'Kochi', ship_state: 'Kerala', pincode: '682001',
  }));
  assert.equal(order.demo, true);
  const { order: placed } = await ok(visitor('/api/sf/checkout/confirm', { orderId: order.orderId }));
  assert.equal(placed.status, 'confirmed');
  assert.equal(placed.payment_mode, 'Demo');
  assert.equal(placed.invoice_number ?? '', '');
  assert.equal((await ok(visitor('/api/sf/cart'))).items.length, 0);
  assert.equal((await ok(visitor('/api/sf/orders'))).orders.length, 1);
  assert.equal((await ok(client()('/api/sf/me'))).customer, null);
});

const inDays = (n, time = '15:00') => `${new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}T${time}:00`;

test('a booked visit reaches the shop, and is answered once', async (t) => {
  const { client, admin, customer, ok, fails } = await shop(t);
  const password = randomBytes(12).toString('hex');
  await ok(admin('/api/users', { username: 'counter', password, role: 'staff' }));
  const staff = client();
  await ok(staff('/api/login', { username: 'counter', password }));
  const buyer = await customer('9000000001');
  const book = (scheduledAt) => buyer('/api/sf/appointments', { kind: 'video_call', scheduledAt, note: 'Bangles' });
  for (const wrong of ['soon', inDays(-2), inDays(2, '27:00'), `${inDays(2)}<b>`]) await fails(book(wrong), 400);
  const later = await ok(book(inDays(5)));
  const sooner = await ok(book(inDays(2)));

  const list = async () => (await ok(admin('/api/sf/admin/appointments'))).appointments;
  assert.deepEqual((await list()).map((a) => [a.id, a.status, a.customer_phone]), [[later.id, 'pending', '9000000001'], [sooner.id, 'pending', '9000000001']]);
  assert.equal((await ok(admin('/api/dashboard'))).bookings, 2);
  assert.equal((await ok(staff('/api/dashboard'))).bookings, null);

  const answer = (id, word, who = admin) => who(`/api/sf/admin/appointments/${id}/${word}`, {});
  await fails(answer(sooner.id, 'confirm', staff), 403);
  await fails(answer(999, 'confirm'), 404);
  await ok(answer(sooner.id, 'confirm'));
  await fails(answer(sooner.id, 'confirm'), 409, /already confirmed/);
  await ok(answer(later.id, 'cancel'));
  await fails(answer(later.id, 'confirm'), 409, /already cancelled/);
  assert.deepEqual((await list()).map((a) => a.status), ['cancelled', 'confirmed'], 'a confirmed visit stays on the list');
  assert.equal((await ok(admin('/api/dashboard'))).bookings, 0);
});

test('a coupon is checked by the server and takes the right amount off', async (t) => {
  const razorpay = fakeRazorpay();
  const { admin, customer, ok, fails } = await shop(t, { payments: createPayments({ ...KEY, request: razorpay.request }) });
  await ok(admin('/api/rates', { rates: { '22K': 9000 } }));
  const { id } = await ok(admin('/api/sf/admin/products', { ...PIECE, netWeight: 0.5 })); // 4,950 before GST
  const buyer = await customer('9000000001');
  await ok(buyer('/api/sf/cart', { productId: id }));
  assert.equal((await ok(buyer('/api/sf/shop'))).coupons, false);

  const make = (row) => admin('/api/sf/coupons', { kind: 'percent', value: 10, ...row });
  await fails(buyer('/api/sf/coupons', { code: 'MINE', kind: 'percent', value: 50 }), 401);
  for (const wrong of [{ code: 'TWO WORDS' }, { code: 'BIG', value: 150 }, { code: 'NIL', value: 0 }, { code: 'NOFLAT', kind: 'flat', value: 0 },
    { code: 'BACK', validFrom: '2030-02-01', validTo: '2030-01-01' }]) await fails(make(wrong), 400);
  await ok(make({ code: 'ten', maxUses: 1 }));
  await fails(make({ code: 'TEN' }), 409, /already exists/);
  await ok(make({ code: 'SHIPFREE', kind: 'free_shipping', value: '' }));
  await ok(make({ code: 'OLD', validTo: '2020-01-01' }));
  await ok(make({ code: 'LATER', validFrom: '2999-01-01' }));
  await ok(make({ code: 'BIGORDER', minOrder: 5000 }));
  await ok(make({ code: 'ALL', kind: 'flat', value: 90000 }));
  assert.equal((await ok(buyer('/api/sf/shop'))).coupons, true);

  const quote = (couponCode) => buyer('/api/sf/checkout/quote', { couponCode });
  await fails(quote('OLD'), 400, /ended/);
  await fails(quote('LATER'), 400, /not started/);
  await fails(quote('BIGORDER'), 400, /₹5,000 or more/);
  await fails(quote('ALL'), 400, /whole price/);
  await fails(quote('NOPE'), 400, /could not find/);
  assert.equal((await ok(quote('shipfree'))).ship.shipping, 0);
  const seen = await ok(quote('ten'));
  assert.deepEqual([seen.code, seen.ship.couponDiscount, seen.ship.gst, seen.ship.shipping, seen.ship.total, seen.pickup.total],
    ['TEN', 49500, 13365, 15000, 473865, 458865]);

  const pickup = { fulfillment: 'pickup', ship_name: 'Asha', ship_phone: '9000000001', couponCode: 'TEN' };
  const order = await ok(buyer('/api/sf/checkout/init', pickup));
  assert.equal(razorpay.orders.get(order.checkout.order_id).amount, seen.pickup.total, 'the price shown is the price charged');
  await ok(buyer('/api/sf/checkout/confirm', { orderId: order.orderId, ...razorpay.pay(order.checkout.order_id) }));
  const { coupons } = await ok(admin('/api/sf/coupons'));
  const ten = coupons.find((c) => c.code === 'TEN');
  assert.equal(ten.uses, 1);
  await ok(buyer('/api/sf/cart', { productId: id }));
  await fails(quote('TEN'), 400, /used up/);
  const free = coupons.find((c) => c.code === 'SHIPFREE');
  await ok(admin(`/api/sf/coupons/${free.id}/toggle`, {}));
  await fails(quote('SHIPFREE'), 400, /could not find/);
  await fails(admin('/api/sf/coupons/999/toggle', {}), 404);
});

test('without WhatsApp keys nothing is sent or counted as sent', async (t) => {
  const { db, admin, customer, ok, fails } = await shop(t);
  await customer('9000000001');
  await ok(admin('/api/rates', { rates: { '22K': 9000 } }));
  assert.equal((await ok(admin('/api/sf/admin/schemes'))).whatsapp, false);
  await fails(admin('/api/sf/admin/remind-schemes', {}), 503, /not set up/);
  await fails(admin('/api/sf/admin/notify-rates', {}), 503, /not set up/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sf_notifications').get().n, 0);
});
