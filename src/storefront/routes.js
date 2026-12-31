import { randomBytes } from 'node:crypto';
import { indiaDay, GST_PERCENT, PURITIES } from '../billing.js';
import { HttpError, bad, conflict, text, optional, oneOf, money, scaled, day } from '../lib/input.js';
import { livePrice } from './pricing.js';
import { whatsappReady, sendOtp, notifyOrderConfirmed, notifyOrderDispatched, notifyOrderDelivered, notifySchemeDue, notifyDailyRates } from './notify.js';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_MS = 10 * 60 * 1000;

// A piece tied to a stock item leaves the store when that item is sold or removed.
const ON_SALE = "p.active = 1 AND (p.item_id IS NULL OR EXISTS (SELECT 1 FROM items i WHERE i.id = p.item_id AND i.status = 'in_stock'))";

export default function storefront(db, ctx, route, readPhoto) {
  const { payments } = ctx;
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const insert = (table, row) => {
    const keys = Object.keys(row);
    return Number(run(
      `INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})`,
      ...Object.values(row),
    ).lastInsertRowid);
  };

  const stamp = () => new Date().toISOString();
  const today = () => indiaDay(new Date());

  function sfCustomer(req) {
    const token = /(?:^|;\s*)sfsid=([a-f0-9]+)/.exec(req?.headers?.cookie ?? '')?.[1];
    if (!token) return null;
    const session = one('SELECT * FROM sf_sessions WHERE token = ?', token);
    if (!session || session.expires_at < stamp()) return null;
    return one('SELECT * FROM sf_customers WHERE id = ?', session.customer_id);
  }

  function requireSfCustomer(req) {
    const c = sfCustomer(req);
    if (!c) throw new HttpError(401, 'Sign in to continue');
    return c;
  }

  function nextOrderNumber() {
    const { last } = one(
      `INSERT INTO counters (prefix, last) VALUES ('WEB-',1) ON CONFLICT(prefix) DO UPDATE SET last=last+1 RETURNING last`,
    );
    return `WEB-${String(last).padStart(4, '0')}`;
  }

  function productWithPricing(product) {
    const rates = ctx.rateMap();
    const media = all('SELECT kind, url FROM sf_product_media WHERE product_id = ? ORDER BY sort_order', product.id);
    return { ...product, media, pricing: livePrice(product, rates) };
  }

  function fullProduct(id) {
    const p = one(`SELECT p.* FROM sf_products p WHERE p.id = ? AND ${ON_SALE}`, Number(id));
    if (!p) throw new HttpError(404, 'Product not found');
    const media = all('SELECT * FROM sf_product_media WHERE product_id = ? ORDER BY sort_order', p.id);
    const collections = all(
      `SELECT c.slug, c.name FROM sf_collections c
       JOIN sf_product_collections pc ON pc.collection_id = c.id WHERE pc.product_id = ?`, p.id,
    );
    return { ...productWithPricing(p), media, collections };
  }

  // The demo prints sign-in codes in its own window instead of sending them.
  const canSendCodes = whatsappReady || Boolean(ctx.demoLogins);

  // Trial shopping with mock data: switched on by the store_demo setting, and off by itself once payments work.
  const demoShop = () => !payments.ready && one("SELECT value FROM settings WHERE key = 'store_demo'")?.value === '1';
  // A trial visitor gets an empty account of their own. Never one found by phone number, which anyone could type.
  const demoSignIn = () => demoShop() && !whatsappReady;

  // ---- Catalogue (public) ----

  // Only what a shop prints on its signboard; the full settings stay behind a login.
  route('GET', '/api/sf/shop', 'public', () => {
    const rows = all("SELECT key, value FROM settings WHERE key IN ('shop_name', 'shop_address', 'shop_phone')");
    return {
      ...Object.fromEntries(rows.map((r) => [r.key, r.value])),
      online_payment: payments.ready, sign_in: canSendCodes, demo: demoShop(), demo_sign_in: demoSignIn(),
      coupons: Boolean(one("SELECT 1 FROM sf_coupons WHERE active = 1 AND (valid_to = '' OR valid_to >= ?)", today())),
    };
  });

  route('GET', '/api/sf/collections', 'public', () => ({
    collections: all('SELECT * FROM sf_collections WHERE active = 1 ORDER BY sort_order'),
  }));

  route('GET', '/api/sf/products', 'public', ({ query }) => {
    const wheres = [ON_SALE];
    const args = [];

    const collection = query.get('collection');
    if (collection) {
      wheres.push('EXISTS (SELECT 1 FROM sf_product_collections pc JOIN sf_collections c ON c.id=pc.collection_id WHERE pc.product_id=p.id AND c.slug=?)');
      args.push(collection);
    }
    const metal = query.get('metal');
    if (metal) { wheres.push('p.metal = ?'); args.push(metal); }
    const purity = query.get('purity');
    if (purity) { wheres.push('p.purity = ?'); args.push(purity); }
    const occasion = query.get('occasion');
    if (occasion) { wheres.push('p.occasion = ?'); args.push(occasion); }
    const featured = query.get('featured');
    if (featured) { wheres.push('p.featured = 1'); }

    const minPrice = query.get('minPrice');
    const maxPrice = query.get('maxPrice');
    const rates = ctx.rateMap();

    const products = all(
      `SELECT p.* FROM sf_products p WHERE ${wheres.join(' AND ')} ORDER BY p.featured DESC, p.id DESC`,
      ...args,
    ).map((p) => productWithPricing(p));

    const filtered = products.filter((p) => {
      if (minPrice && p.pricing.total_price < Number(minPrice) * 100) return false;
      if (maxPrice && p.pricing.total_price > Number(maxPrice) * 100) return false;
      return true;
    });

    return { products: filtered };
  });

  route('GET', '/api/sf/products/:id', 'public', ({ params }) => fullProduct(params[0]));

  route('GET', '/api/sf/rates', 'public', () => ({ rates: ctx.currentRates() }));

  route('GET', '/api/sf/pincode', 'public', ({ query }) => {
    if (demoShop()) return { serviceable: 1, courier: '', cod: 0 };
    const pincode = text(query.get('pincode') ?? '', 'Pincode', { max: 6 });
    const row = one('SELECT * FROM sf_pincodes WHERE pincode = ?', pincode);
    return { serviceable: row?.serviceable ?? 0, courier: row?.courier ?? '', cod: row?.cod_available ?? 0 };
  });

  // ---- Auth ----

  route('POST', '/api/sf/otp/send', 'public', async ({ body }) => {
    if (!canSendCodes) throw new HttpError(503, 'Online sign-in is not open yet. Please contact the showroom.');
    const phone = text(body.phone, 'Phone', { max: 15 }).replace(/\s/g, '');
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expires_at = new Date(Date.now() + OTP_MS).toISOString();
    run('DELETE FROM sf_otp WHERE phone = ?', phone);
    insert('sf_otp', { phone, code, expires_at, used: 0 });
    try {
      await sendOtp(phone, code);
    } catch (error) {
      console.error(error.message);
      throw new HttpError(502, 'The code could not be sent. Check the number and try again.');
    }
    return { ok: true };
  });

  route('POST', '/api/sf/otp/verify', 'public', ({ body, res }) => {
    const phone = text(body.phone, 'Phone', { max: 15 }).replace(/\s/g, '');
    const code = text(body.code, 'Code', { max: 6 });
    const otp = one('SELECT * FROM sf_otp WHERE phone = ? AND used = 0 AND expires_at > ?', phone, stamp());
    if (!otp || otp.code !== code) throw bad('Invalid or expired code');
    run('UPDATE sf_otp SET used = 1 WHERE id = ?', otp.id);

    let customer = one('SELECT * FROM sf_customers WHERE phone = ?', phone);
    if (!customer) {
      const id = insert('sf_customers', { phone, created_at: stamp() });
      customer = one('SELECT * FROM sf_customers WHERE id = ?', id);
    }
    return startSession(res, customer);
  });

  function startSession(res, customer) {
    const token = randomBytes(32).toString('hex');
    insert('sf_sessions', { token, customer_id: customer.id, expires_at: new Date(Date.now() + SESSION_MS).toISOString() });
    res.setHeader('Set-Cookie', `sfsid=${token}; HttpOnly; SameSite=Strict; Path=/`);
    return { customer: publicCustomer(customer) };
  }

  route('POST', '/api/sf/demo/sign-in', 'public', ({ res }) => {
    if (!demoSignIn()) throw new HttpError(404, 'Not found');
    const id = insert('sf_customers', { phone: `demo-${randomBytes(6).toString('hex')}`, created_at: stamp() });
    return startSession(res, one('SELECT * FROM sf_customers WHERE id = ?', id));
  });

  route('POST', '/api/sf/logout', 'public', ({ req, res }) => {
    const token = /(?:^|;\s*)sfsid=([a-f0-9]+)/.exec(req?.headers?.cookie ?? '')?.[1];
    if (token) run('DELETE FROM sf_sessions WHERE token = ?', token);
    res.setHeader('Set-Cookie', 'sfsid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return { ok: true };
  });

  const publicCustomer = (c) => ({
    id: c.id, phone: c.phone, name: c.name, email: c.email,
    address_line: c.address_line, city: c.city, state: c.state, pincode: c.pincode,
    whatsapp_opt_in: c.whatsapp_opt_in, email_opt_in: c.email_opt_in, has_pan: Boolean(c.pan),
  });

  route('GET', '/api/sf/me', 'public', ({ req }) => {
    const c = sfCustomer(req);
    return { customer: c ? publicCustomer(c) : null };
  });

  route('POST', '/api/sf/me', 'public', ({ body, req }) => {
    const c = requireSfCustomer(req);
    const row = {
      name: optional(body.name, 'Name'),
      email: optional(body.email, 'Email', 200),
      pan: optional(body.pan, 'PAN', 10).toUpperCase() || c.pan, // the form never shows a saved PAN
      address_line: optional(body.address_line, 'Address'),
      city: optional(body.city, 'City', 60),
      state: optional(body.state, 'State', 60),
      pincode: optional(body.pincode, 'Pincode', 6),
      whatsapp_opt_in: body.whatsapp_opt_in ? 1 : 0,
      email_opt_in: body.email_opt_in ? 1 : 0,
    };
    if (row.pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(row.pan)) throw bad('PAN must look like ABCDE1234F');
    run(`UPDATE sf_customers SET ${Object.keys(row).map((k) => `${k}=?`).join(',')} WHERE id = ?`,
      ...Object.values(row), c.id);
    return { customer: publicCustomer(one('SELECT * FROM sf_customers WHERE id = ?', c.id)) };
  });

  // ---- Wishlist ----

  route('GET', '/api/sf/wishlist', 'public', ({ req }) => {
    const c = requireSfCustomer(req);
    const rows = all(
      `SELECT p.*, w.added_at FROM sf_wishlist w JOIN sf_products p ON p.id = w.product_id WHERE w.customer_id = ?`,
      c.id,
    );
    return { wishlist: rows.map(productWithPricing) };
  });

  route('POST', '/api/sf/wishlist/:id', 'public', ({ params, req }) => {
    const c = requireSfCustomer(req);
    const product = one('SELECT id FROM sf_products WHERE id = ? AND active = 1', Number(params[0]));
    if (!product) throw new HttpError(404, 'Product not found');
    run('INSERT OR IGNORE INTO sf_wishlist (customer_id, product_id, added_at) VALUES (?,?,?)', c.id, product.id, stamp());
    return { ok: true };
  });

  route('POST', '/api/sf/wishlist/:id/remove', 'public', ({ params, req }) => {
    const c = requireSfCustomer(req);
    run('DELETE FROM sf_wishlist WHERE customer_id = ? AND product_id = ?', c.id, Number(params[0]));
    return { ok: true };
  });

  // ---- Cart ----

  function cartKey(req, customer) {
    if (customer) return { customer_id: customer.id, session_key: '' };
    const key = /(?:^|;\s*)sfcart=([a-f0-9]+)/.exec(req?.headers?.cookie ?? '')?.[1] ?? randomBytes(16).toString('hex');
    return { customer_id: null, session_key: key };
  }

  route('GET', '/api/sf/cart', 'public', ({ req, res }) => {
    const c = sfCustomer(req);
    const { customer_id, session_key } = cartKey(req, c);
    const where = customer_id ? 'customer_id = ?' : 'session_key = ?';
    const arg = customer_id ?? session_key;
    if (!customer_id && session_key) {
      res.setHeader('Set-Cookie', `sfcart=${session_key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`);
    }
    const items = all(
      `SELECT c.*, p.name, p.purity, p.net_weight, p.making_type, p.making_value, p.stone_value
       FROM sf_cart c JOIN sf_products p ON p.id = c.product_id WHERE c.${where}`, arg,
    );
    const rates = ctx.rateMap();
    return { items: items.map((i) => ({ ...i, pricing: livePrice(i, rates) })) };
  });

  route('POST', '/api/sf/cart', 'public', ({ body, req, res }) => {
    const c = sfCustomer(req);
    const { customer_id, session_key } = cartKey(req, c);
    if (!customer_id && session_key) {
      res.setHeader('Set-Cookie', `sfcart=${session_key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`);
    }
    const product = one(`SELECT p.* FROM sf_products p WHERE p.id = ? AND ${ON_SALE}`, Number(body.productId));
    if (!product) throw new HttpError(404, 'Product not found');
    const rates = ctx.rateMap();
    const { total_price } = livePrice(product, rates);
    const where = customer_id ? 'customer_id = ?' : 'session_key = ?';
    const arg = customer_id ?? session_key;
    const existing = one(`SELECT id FROM sf_cart WHERE ${where} AND product_id = ?`, arg, product.id);
    if (existing && product.item_id) return { ok: true }; // there is only one of it
    if (existing) {
      run('UPDATE sf_cart SET quantity = quantity + 1 WHERE id = ?', existing.id);
    } else {
      insert('sf_cart', { customer_id, session_key, product_id: product.id, quantity: 1, rate_snapshot: total_price, added_at: stamp() });
    }
    return { ok: true };
  });

  route('POST', '/api/sf/cart/:id/remove', 'public', ({ params, req }) => {
    const c = sfCustomer(req);
    const { customer_id, session_key } = cartKey(req, c);
    const where = customer_id ? 'customer_id = ?' : 'session_key = ?';
    run(`DELETE FROM sf_cart WHERE id = ? AND ${where}`, Number(params[0]), customer_id ?? session_key);
    return { ok: true };
  });

  // ---- Checkout ----

  function cartTotal(cartItems, rateMap, coupon, fulfillment) {
    const subtotal = cartItems.reduce((s, i) => s + livePrice(i, rateMap).base_price * i.quantity, 0);
    let couponDiscount = 0;
    if (coupon) {
      if (coupon.kind === 'percent') couponDiscount = Math.round((subtotal * coupon.value) / 10000);
      else if (coupon.kind === 'flat') couponDiscount = Math.min(coupon.value, subtotal);
    }
    const taxable = subtotal - couponDiscount;
    const gst = Math.round((taxable * GST_PERCENT) / 100);
    const free = fulfillment === 'pickup' || coupon?.kind === 'free_shipping' || subtotal > 1000000;
    const shipping = free ? 0 : 15000;
    return { subtotal, couponDiscount, taxable, gst, shipping, total: taxable + gst + shipping };
  }

  const shopName = () => ctx.shopSettings().shop_name || 'Jewellery store';

  function checkoutCart(c) {
    const cartItems = all(
      `SELECT ci.product_id, ci.quantity, p.name, p.purity, p.net_weight, p.making_type, p.making_value, p.stone_value,
         p.item_id, (${ON_SALE}) AS on_sale
       FROM sf_cart ci JOIN sf_products p ON p.id=ci.product_id WHERE ci.customer_id = ?`, c.id,
    );
    if (!cartItems.length) throw bad('Your cart is empty');
    const gone = cartItems.find((i) => !i.on_sale || (i.item_id && i.quantity > 1));
    if (gone) throw conflict(`${gone.name} is no longer available${gone.on_sale ? ' in that quantity' : ''}. Remove it from your cart to continue.`);
    const rates = ctx.rateMap();
    if (cartItems.some((i) => !rates[i.purity])) {
      throw new HttpError(503, "Today's metal rate is not set yet, so we cannot take this order. Please try again later.");
    }
    return { cartItems, rates };
  }

  function findCoupon(code, cartItems, rates) {
    const coupon = one('SELECT * FROM sf_coupons WHERE code = ? AND active = 1', text(code, 'Coupon code', { max: 30 }));
    if (!coupon) throw bad('We could not find that code. Check the spelling and try again.');
    const now = today();
    if (coupon.valid_from && now < coupon.valid_from) throw bad('This code has not started yet');
    if (coupon.valid_to && now > coupon.valid_to) throw bad('This code has ended');
    if (coupon.max_uses && coupon.uses >= coupon.max_uses) throw bad('This code has been used up');
    const { subtotal, taxable } = cartTotal(cartItems, rates, coupon, 'pickup');
    if (subtotal < coupon.min_order) {
      throw bad(`This code is for orders of ₹${(coupon.min_order / 100).toLocaleString('en-IN')} or more before GST`);
    }
    // A payment cannot be for nothing.
    if (taxable < 100) throw bad('This code covers the whole price, so it cannot be used online. Please contact the showroom.');
    return coupon;
  }

  // What the order would cost with a code, before anything is saved.
  route('POST', '/api/sf/checkout/quote', 'public', ({ body, req }) => {
    const { cartItems, rates } = checkoutCart(requireSfCustomer(req));
    const coupon = findCoupon(body.couponCode, cartItems, rates);
    const [ship, pickup] = ['ship', 'pickup'].map((way) => cartTotal(cartItems, rates, coupon, way));
    return { code: coupon.code, kind: coupon.kind, ship, pickup };
  });

  route('POST', '/api/sf/checkout/init', 'public', async ({ body, req }) => {
    const c = requireSfCustomer(req);
    const { cartItems, rates } = checkoutCart(c);

    const fulfillment = oneOf(body.fulfillment ?? 'ship', ['ship', 'pickup'], 'Fulfillment');
    const ship = fulfillment === 'ship';
    const address = {
      ship_name: text(body.ship_name, 'Name'),
      ship_phone: text(body.ship_phone, 'Phone', { max: 15 }),
      ship_line: text(ship ? body.ship_line : '', 'Address', { required: ship }),
      ship_city: text(ship ? body.ship_city : '', 'City', { required: ship, max: 60 }),
      ship_state: text(ship ? body.ship_state : '', 'State', { required: ship, max: 60 }),
      ship_pincode: text(ship ? body.pincode : '', 'Pincode', { required: ship, max: 6 }),
    };
    const demo = demoShop();
    if (ship && !demo && !one('SELECT 1 FROM sf_pincodes WHERE pincode = ? AND serviceable = 1', address.ship_pincode)) {
      throw bad(`We don't deliver to pincode ${address.ship_pincode} yet`);
    }

    const coupon = body.couponCode ? findCoupon(body.couponCode, cartItems, rates) : null;
    const totals = cartTotal(cartItems, rates, coupon, fulfillment);

    // A trial order asks for no identity numbers.
    const pan = demo ? '' : optional(body.pan, 'PAN', 10).toUpperCase() || c.pan;
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw bad('PAN must look like ABCDE1234F');
    if (!demo && totals.total >= 20000000 && !pan) throw bad('Add your PAN for orders of ₹2,00,000 or more');
    if (!demo && pan !== c.pan) run('UPDATE sf_customers SET pan = ? WHERE id = ?', pan, c.id);

    const number = demo ? `DEMO-${randomBytes(4).toString('hex').toUpperCase()}` : nextOrderNumber();
    const rzOrder = demo ? { id: '' } : await payments.createOrder({ amount: totals.total, receipt: number });

    // GST follows where the piece is handed over: here for pick up, otherwise the delivery state.
    const local = !ship || address.ship_state.toUpperCase() === 'KERALA';
    const half = Math.floor(totals.gst / 2);
    const orderId = ctx.tx(() => {
      const id = insert('sf_orders', {
        number, customer_id: c.id, fulfillment, ...address, pan,
        razorpay_order_id: rzOrder.id, payment_mode: demo ? 'Demo' : '',
        coupon_code: coupon?.code ?? '', coupon_discount: totals.couponDiscount,
        subtotal: totals.subtotal, shipping: totals.shipping, taxable: totals.taxable,
        cgst: local ? half : 0, sgst: local ? totals.gst - half : 0, igst: local ? 0 : totals.gst,
        total: totals.total, created_at: stamp(),
      });
      for (const item of cartItems) {
        const pricing = livePrice(item, rates);
        insert('sf_order_lines', {
          order_id: id, product_id: item.product_id,
          name: item.name, purity: item.purity, net_weight: item.net_weight,
          rate_paise: pricing.rate_per_gram, making_type: item.making_type, making_value: item.making_value,
          stone_value: item.stone_value, quantity: item.quantity,
          unit_price: pricing.base_price, total_price: pricing.base_price * item.quantity,
        });
      }
      return id;
    });

    if (demo) return { orderId, number, totals, demo: true };
    return {
      orderId, number, totals,
      checkout: payments.checkoutOptions({
        orderId: rzOrder.id, amount: totals.total, shopName: shopName(), description: `Order ${number}`,
        customer: { name: address.ship_name, phone: address.ship_phone },
      }),
    };
  });

  // Safe to call twice: only the first call changes anything.
  async function markPaid(order, paymentId) {
    const changed = ctx.tx(() => {
      const { changes } = run(
        `UPDATE sf_orders SET payment_status='paid', razorpay_payment_id=?, payment_mode='Razorpay',
         status='confirmed', confirmed_at=? WHERE id=? AND payment_status='pending'`, paymentId, stamp(), order.id,
      );
      if (!changes) return false;
      run('UPDATE sf_orders SET invoice_number=? WHERE id=?', ctx.nextNumber('WINV'), order.id);
      if (order.coupon_code) run('UPDATE sf_coupons SET uses=uses+1 WHERE code=?', order.coupon_code);
      const bought = 'SELECT product_id FROM sf_order_lines WHERE order_id=?';
      run(`DELETE FROM sf_cart WHERE customer_id=? AND product_id IN (${bought})`, order.customer_id, order.id);
      // A single stock piece cannot be sold online twice. It stays in stock until it is billed.
      run(`UPDATE sf_products SET active=0 WHERE item_id IS NOT NULL AND id IN (${bought})`, order.id);
      return true;
    });
    const paid = one('SELECT * FROM sf_orders WHERE id=?', order.id);
    if (changed) {
      await notifyOrderConfirmed(one('SELECT * FROM sf_customers WHERE id=?', order.customer_id), paid)
        .catch((error) => console.error(error.message));
    }
    return paid;
  }

  route('POST', '/api/sf/checkout/confirm', 'public', async ({ body, req }) => {
    const c = requireSfCustomer(req);
    const order = one('SELECT * FROM sf_orders WHERE id = ? AND customer_id = ?', Number(body.orderId) || 0, c.id);
    if (!order) throw new HttpError(404, 'Order not found');
    if (order.payment_status === 'paid') return { order };
    if (order.payment_mode === 'Demo') {
      if (!demoShop()) throw conflict('Trial orders are closed');
      // No money moved: no invoice number, no coupon use, no stock change and no message.
      ctx.tx(() => {
        run(`UPDATE sf_orders SET payment_status='paid', status='confirmed', confirmed_at=? WHERE id=?`, stamp(), order.id);
        run('DELETE FROM sf_cart WHERE customer_id=? AND product_id IN (SELECT product_id FROM sf_order_lines WHERE order_id=?)', c.id, order.id);
      });
      return { order: one('SELECT * FROM sf_orders WHERE id=?', order.id) };
    }
    return { order: await markPaid(order, await payments.confirm(body, order.razorpay_order_id, order.total)) };
  });

  // Someone may pay and close the page before it reports back, so recent unpaid records are checked with Razorpay.
  const recent = () => new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  async function settle(rows, amountOf, paid) {
    if (!payments.ready) return;
    await Promise.all(rows.map(async (row) => {
      try {
        const id = await payments.find(row.razorpay_order_id, amountOf(row));
        if (id) await paid(row, id);
      } catch (error) {
        console.error('Payment check failed:', error.message);
      }
    }));
  }
  const settleOrders = (where, ...args) => settle(
    all(`SELECT * FROM sf_orders WHERE payment_status='pending' AND razorpay_order_id<>'' AND created_at > ? ${where}
         ORDER BY id DESC LIMIT 10`, recent(), ...args), (o) => o.total, markPaid);

  // ---- Order history ----

  // Checkouts that were never paid are not orders to the customer.
  route('GET', '/api/sf/orders', 'public', async ({ req }) => {
    const c = requireSfCustomer(req);
    await settleOrders('AND customer_id=?', c.id);
    const orders = all(
      `SELECT o.*, COUNT(l.id) AS items FROM sf_orders o
       LEFT JOIN sf_order_lines l ON l.order_id=o.id WHERE o.customer_id=? AND o.payment_status<>'pending' GROUP BY o.id ORDER BY o.id DESC`,
      c.id,
    );
    return { orders };
  });

  route('GET', '/api/sf/orders/:id', 'public', ({ params, req }) => {
    const c = requireSfCustomer(req);
    const order = one('SELECT * FROM sf_orders WHERE id=? AND customer_id=?', Number(params[0]), c.id);
    if (!order) throw new HttpError(404, 'Order not found');
    const lines = all('SELECT * FROM sf_order_lines WHERE order_id=?', order.id);
    return { order, lines };
  });

  // ---- Admin: order management ----

  route('POST', '/api/sf/orders/:id/dispatch', 'admin', async ({ body, params }) => {
    const order = one('SELECT * FROM sf_orders WHERE id=?', Number(params[0]));
    if (!order) throw new HttpError(404, 'Order not found');
    if (order.status !== 'confirmed' || order.fulfillment !== 'ship') throw conflict('Only a paid delivery order can be sent');
    run(
      `UPDATE sf_orders SET status='dispatched', courier=?, tracking_id=?, dispatched_at=? WHERE id=?`,
      text(body.courier, 'Courier'), text(body.trackingId, 'Tracking ID'), stamp(), order.id,
    );
    const c = one('SELECT * FROM sf_customers WHERE id=?', order.customer_id);
    const updated = one('SELECT * FROM sf_orders WHERE id=?', order.id);
    await notifyOrderDispatched(c, updated).catch(() => {});
    return { ok: true };
  });

  route('POST', '/api/sf/orders/:id/deliver', 'admin', async ({ params }) => {
    const order = one('SELECT * FROM sf_orders WHERE id=?', Number(params[0]));
    if (!order) throw new HttpError(404, 'Order not found');
    if (order.status !== (order.fulfillment === 'ship' ? 'dispatched' : 'confirmed')) {
      throw conflict('This order is not ready to be marked as delivered');
    }
    run(`UPDATE sf_orders SET status='delivered', delivered_at=? WHERE id=?`, stamp(), order.id);
    const c = one('SELECT * FROM sf_customers WHERE id=?', order.customer_id);
    await notifyOrderDelivered(c, order).catch(() => {});
    return { ok: true };
  });

  route('GET', '/api/sf/admin/orders', 'admin', async () => {
    await settleOrders('');
    return {
      online_payment: payments.ready,
      orders: all(
        `SELECT o.*, c.phone AS customer_phone,
           (SELECT GROUP_CONCAT(l.name || CASE WHEN l.quantity > 1 THEN ' x ' || l.quantity ELSE '' END, ', ')
            FROM sf_order_lines l WHERE l.order_id=o.id) AS pieces
         FROM sf_orders o JOIN sf_customers c ON c.id=o.customer_id
         WHERE o.payment_status<>'pending' ORDER BY o.id DESC LIMIT 200`,
      ),
    };
  });

  // ---- Coupons (admin) ----

  route('GET', '/api/sf/coupons', 'admin', () => ({ coupons: all('SELECT * FROM sf_coupons ORDER BY id DESC') }));
  route('POST', '/api/sf/coupons', 'admin', ({ body }) => {
    const row = {
      code: text(body.code, 'Code', { max: 30 }).toUpperCase(),
      kind: oneOf(body.kind, ['percent', 'flat', 'free_shipping'], 'Kind'),
      value: body.kind === 'free_shipping' ? 0 : money(body.value, 'Discount'),
      min_order: money(body.minOrder, 'Minimum order'),
      max_uses: scaled(body.maxUses || 0, 1, 'Number of uses'),
      valid_from: day(body.validFrom, 'First day', { required: false }),
      valid_to: day(body.validTo, 'Last day', { required: false }),
      active: 1, uses: 0,
    };
    if (!/^[A-Z0-9-]{3,}$/.test(row.code)) throw bad('Use 3 or more letters and digits for the code, with no spaces');
    if (row.kind === 'percent' && (row.value < 100 || row.value > 9900)) throw bad('Enter a discount from 1% to 99%');
    if (row.kind === 'flat' && row.value < 100) throw bad('Enter an amount of ₹1 or more');
    if (row.valid_from && row.valid_to && row.valid_to < row.valid_from) throw bad('The last day is before the first day');
    return { id: ctx.unique(() => insert('sf_coupons', row), 'That code already exists') };
  });
  route('POST', '/api/sf/coupons/:id/toggle', 'admin', ({ params }) => {
    const coupon = ctx.must('sf_coupons', params[0], 'Coupon');
    run('UPDATE sf_coupons SET active = 1-active WHERE id=?', coupon.id);
    return { ok: true };
  });

  // ---- Collections and product admin ----

  route('GET', '/api/sf/admin/collections', 'admin', () => ({
    collections: all('SELECT * FROM sf_collections ORDER BY sort_order'),
  }));
  route('POST', '/api/sf/admin/collections', 'admin', ({ body }) => {
    const id = insert('sf_collections', {
      slug: text(body.slug, 'Slug', { max: 60 }),
      name: text(body.name, 'Name'),
      description: optional(body.description, 'Description'),
      image_url: optional(body.imageUrl, 'Image URL'),
      sort_order: scaled(body.sortOrder ?? 0, 1, 'Sort order'),
      active: 1,
    });
    return { id };
  });

  route('GET', '/api/sf/admin/products', 'admin', () => {
    const links = all('SELECT * FROM sf_product_collections');
    const media = all('SELECT id, product_id, kind, url FROM sf_product_media ORDER BY sort_order, id');
    const rates = ctx.rateMap();
    return {
      products: all(
        `SELECT p.*, i.tag AS item_tag, i.status AS item_status FROM sf_products p
         LEFT JOIN items i ON i.id=p.item_id ORDER BY p.id DESC`,
      ).map((p) => ({
        ...p,
        media: media.filter((m) => m.product_id === p.id),
        collection_ids: links.filter((l) => l.product_id === p.id).map((l) => l.collection_id),
        price: rates[p.purity] ? livePrice(p, rates).total_price : null,
      })),
    };
  });

  const decimal = (value, label, max) => scaled(value === '' ? 0 : value ?? 0, 1000, label, { max: max * 1000 }) / 1000;

  // Reads the form. When editing, anything not sent keeps its saved value.
  function productRow(body, old = {}) {
    const pick = (key, saved, fallback) => body[key] ?? saved ?? fallback;
    const row = {
      item_id: Number(pick('itemId', old.item_id, 0)) || null,
      name: text(pick('name', old.name), 'Name'),
      short_desc: optional(pick('shortDesc', old.short_desc), 'Short description'),
      full_desc: optional(pick('fullDesc', old.full_desc), 'Description', 5000),
      occasion: optional(pick('occasion', old.occasion), 'Occasion', 60),
      metal: oneOf(pick('metal', old.metal, 'gold'), ['gold', 'silver', 'diamond'], 'Type'),
      purity: oneOf(pick('purity', old.purity), Object.keys(PURITIES), 'Purity'),
      gross_weight: decimal(pick('grossWeight', old.gross_weight), 'Gross weight', 100000),
      net_weight: decimal(pick('netWeight', old.net_weight), 'Net weight', 100000),
      making_type: oneOf(pick('makingType', old.making_type, 'per_gram'), ['per_gram', 'percent', 'flat'], 'Making charge type'),
      making_value: decimal(pick('makingValue', old.making_value), 'Making charge', 10000000),
      stone_value: money(body.stoneValue ?? (old.stone_value ?? 0) / 100, 'Stone value'),
      diamond_carat: decimal(pick('diamondCarat', old.diamond_carat), 'Carat', 1000),
      diamond_colour: optional(pick('diamondColour', old.diamond_colour), 'Diamond colour', 10),
      diamond_clarity: optional(pick('diamondClarity', old.diamond_clarity), 'Diamond clarity', 10),
      diamond_cert: optional(pick('diamondCert', old.diamond_cert), 'Certificate', 10),
      bis_hallmark: pick('bisHallmark', old.bis_hallmark) ? 1 : 0,
      huid: optional(pick('huid', old.huid), 'HUID', 6).toUpperCase(),
      active: pick('active', old.active) ? 1 : 0,
      featured: pick('featured', old.featured) ? 1 : 0,
    };
    if (!row.net_weight) throw bad('Enter the net weight');
    if (!row.gross_weight) row.gross_weight = row.net_weight;
    if (row.net_weight > row.gross_weight) throw bad('Net weight cannot be more than gross weight');
    if ((row.metal === 'silver') !== row.purity.startsWith('S')) throw bad('The purity does not match the metal');
    if (row.huid && !/^[A-Z0-9]{6}$/.test(row.huid)) throw bad('HUID must be 6 letters or digits');
    if (row.item_id && row.item_id !== old.item_id) {
      if (ctx.must('items', row.item_id, 'Stock item').status !== 'in_stock') throw bad('That stock item is no longer in stock');
      if (one('SELECT 1 FROM sf_products WHERE item_id=? AND id<>?', row.item_id, old.id ?? 0)) {
        throw conflict('That stock item is already in the store');
      }
    }
    return row;
  }
  function setCollections(id, collectionIds) {
    if (!Array.isArray(collectionIds)) return;
    run('DELETE FROM sf_product_collections WHERE product_id=?', id);
    for (const cid of collectionIds) {
      insert('sf_product_collections', { product_id: id, collection_id: ctx.must('sf_collections', cid, 'Collection').id });
    }
  }
  // The web address of a piece comes from its name and never changes afterwards, so shared links keep working.
  function newSlug(name) {
    const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'piece';
    let slug = base;
    for (let n = 2; one('SELECT 1 FROM sf_products WHERE slug=?', slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  route('POST', '/api/sf/admin/products', 'admin', ({ body }) => ctx.tx(() => {
    const row = productRow(body);
    const slug = body.slug ? text(body.slug, 'Slug', { max: 80 }) : newSlug(row.name);
    const id = ctx.unique(() => insert('sf_products', { ...row, slug, created_at: stamp() }), 'That web address is already used');
    setCollections(id, body.collectionIds);
    return { id };
  }));

  route('POST', '/api/sf/admin/products/:id', 'admin', ({ body, params }) => ctx.tx(() => {
    const old = ctx.must('sf_products', params[0], 'Product');
    const row = productRow(body, old);
    run(`UPDATE sf_products SET ${Object.keys(row).map((k) => `${k}=?`)} WHERE id=?`, ...Object.values(row), old.id);
    setCollections(old.id, body.collectionIds);
    return { id: old.id };
  }));

  route('POST', '/api/sf/admin/products/:id/media', 'admin', ({ body, params }) => {
    const id = insert('sf_product_media', {
      product_id: ctx.must('sf_products', params[0], 'Product').id,
      kind: oneOf(body.kind ?? 'image', ['image', 'video'], 'Kind'),
      url: text(body.url, 'URL'),
      sort_order: scaled(body.sortOrder ?? 0, 1, 'Sort order'),
    });
    return { id };
  });

  // The first bytes decide what the file is, not the name or type it was sent with.
  const photoType = (data) => {
    if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
    if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    throw bad('That file is not a JPG or PNG photo');
  };
  route('POST', '/api/sf/admin/products/:id/photos', 'admin', ({ body, params }) => ctx.tx(() => {
    const product = ctx.must('sf_products', params[0], 'Product');
    const type = photoType(body);
    const { n, last } = one('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), -1) AS last FROM sf_product_media WHERE product_id=?', product.id);
    if (n >= 10) throw bad('A piece can have up to 10 photos');
    const url = `/api/sf/images/${insert('sf_images', { type, data: body })}`;
    return { id: insert('sf_product_media', { product_id: product.id, kind: 'image', url, sort_order: last + 1 }), url };
  }), readPhoto);

  // Photos are kept in the order given; any left out are deleted.
  route('POST', '/api/sf/admin/products/:id/photos/arrange', 'admin', ({ body, params }) => ctx.tx(() => {
    const product = ctx.must('sf_products', params[0], 'Product');
    if (!Array.isArray(body.ids)) throw bad('Send the photos to keep');
    const keep = body.ids.map(Number);
    for (const m of all('SELECT * FROM sf_product_media WHERE product_id=?', product.id)) {
      if (keep.includes(m.id)) {
        run('UPDATE sf_product_media SET sort_order=? WHERE id=?', keep.indexOf(m.id), m.id);
      } else {
        run('DELETE FROM sf_product_media WHERE id=?', m.id);
        const image = /^\/api\/sf\/images\/(\d+)$/.exec(m.url)?.[1];
        if (image) run('DELETE FROM sf_images WHERE id=?', Number(image));
      }
    }
    return { ok: true };
  }));

  route('GET', '/api/sf/images/:id', 'public', ({ params, res }) => {
    const image = one('SELECT * FROM sf_images WHERE id=?', Number(params[0]));
    if (!image) throw new HttpError(404, 'Photo not found');
    res.writeHead(200, { 'Content-Type': image.type, 'Cache-Control': 'public, max-age=31536000, immutable' });
    res.end(image.data);
  });

  route('POST', '/api/sf/admin/products/:id/toggle', 'admin', ({ params }) => {
    run('UPDATE sf_products SET active=1-active WHERE id=?', Number(params[0]));
    return { ok: true };
  });

  // ---- Online gold savings scheme ----

  function sfNextSchemeNumber() {
    const { last } = one(
      `INSERT INTO counters (prefix, last) VALUES ('OSC-',1) ON CONFLICT(prefix) DO UPDATE SET last=last+1 RETURNING last`,
    );
    return `OSC-${String(last).padStart(4, '0')}`;
  }

  // Records a scheme payment once. The first one opens the scheme.
  function schemePaid(payment, paymentId) {
    return ctx.tx(() => {
      const { changes } = run(
        "UPDATE sf_scheme_payments SET razorpay_payment_id=? WHERE razorpay_order_id=? AND razorpay_payment_id=''",
        paymentId, payment.razorpay_order_id,
      );
      if (!changes) return;
      const schemeId = payment.scheme_id ?? insert('sf_online_schemes', {
        number: sfNextSchemeNumber(), customer_id: payment.customer_id,
        monthly: payment.monthly, months: payment.months, bonus: 0,
        start_date: today(), status: 'active', created_at: stamp(),
      });
      run('UPDATE sf_scheme_payments SET scheme_id=? WHERE razorpay_order_id=?', schemeId, payment.razorpay_order_id);
      insert('sf_scheme_installments', {
        online_scheme_id: schemeId, amount: payment.monthly, razorpay_payment_id: paymentId, created_at: stamp(),
      });
    });
  }
  async function startSchemePayment(c, { schemeId = null, monthly, months }, description) {
    const rzOrder = await payments.createOrder({ amount: monthly, receipt: `scheme-${schemeId ?? 'new'}-${Date.now()}` });
    insert('sf_scheme_payments', {
      razorpay_order_id: rzOrder.id, customer_id: c.id, scheme_id: schemeId, monthly, months, created_at: stamp(),
    });
    return { checkout: payments.checkoutOptions({ orderId: rzOrder.id, amount: monthly, shopName: shopName(), description, customer: c }) };
  }

  route('GET', '/api/sf/schemes', 'public', async ({ req }) => {
    const c = requireSfCustomer(req);
    await settle(all(
      `SELECT * FROM sf_scheme_payments WHERE customer_id=? AND razorpay_payment_id='' AND created_at > ?
       ORDER BY created_at DESC LIMIT 10`, c.id, recent(),
    ), (p) => p.monthly, schemePaid);
    const schemes = all('SELECT * FROM sf_online_schemes WHERE customer_id=? ORDER BY id DESC', c.id);
    return {
      schemes: schemes.map((s) => {
        const installments = all('SELECT * FROM sf_scheme_installments WHERE online_scheme_id=? ORDER BY id', s.id);
        const paid = installments.reduce((sum, i) => sum + i.amount, 0);
        const count = installments.length;
        const bonus = count >= s.months ? s.bonus : 0;
        return { ...s, installments, paid, count, value: paid + bonus };
      }),
    };
  });

  route('POST', '/api/sf/schemes', 'public', ({ body, req }) => {
    const c = requireSfCustomer(req);
    const monthly = scaled(body.monthly, 100, 'Monthly amount', { min: 50000 });
    const months = scaled(body.months, 1, 'Months', { min: 1, max: 11 });
    return startSchemePayment(c, { monthly, months }, 'Gold savings scheme, first month');
  });

  route('POST', '/api/sf/schemes/:id/pay', 'public', ({ params, req }) => {
    const c = requireSfCustomer(req);
    const scheme = one('SELECT * FROM sf_online_schemes WHERE id=? AND customer_id=?', Number(params[0]), c.id);
    if (!scheme || scheme.status !== 'active') throw bad('Scheme not found or inactive');
    const { n } = one('SELECT COUNT(*) AS n FROM sf_scheme_installments WHERE online_scheme_id=?', scheme.id);
    if (n >= scheme.months) throw conflict('Every month of this scheme is already paid');
    return startSchemePayment(c, { schemeId: scheme.id, monthly: scheme.monthly, months: scheme.months },
      `Scheme ${scheme.number}, month ${n + 1} of ${scheme.months}`);
  });

  route('POST', '/api/sf/schemes/confirm', 'public', async ({ body, req }) => {
    const c = requireSfCustomer(req);
    const payment = one('SELECT * FROM sf_scheme_payments WHERE razorpay_order_id=? AND customer_id=?',
      String(body.razorpay_order_id ?? ''), c.id);
    if (!payment) throw new HttpError(404, 'Payment not found');
    if (!payment.razorpay_payment_id) {
      schemePaid(payment, await payments.confirm(body, payment.razorpay_order_id, payment.monthly));
    }
    return { ok: true };
  });

  // A trial visitor has no phone number to write to.
  const canMessage = (c) => Boolean(c.whatsapp_opt_in) && !c.phone.startsWith('demo-');
  const wasSent = (kind, customerId, payload) => Boolean(one(
    "SELECT 1 FROM sf_notifications WHERE kind=? AND customer_id=? AND payload=? AND date(sent_at, '+330 minutes')=?",
    kind, customerId, payload, today(),
  ));
  // Each message is noted before it goes out, so pressing the button twice in a day never writes to anyone twice.
  async function sendToAll(kind, list, send) {
    if (!whatsappReady) throw new HttpError(503, 'WhatsApp is not set up on the server yet, so nothing was sent');
    let sent = 0;
    let failed = 0;
    for (const { customerId, payload, ...rest } of list) {
      if (wasSent(kind, customerId, payload)) continue;
      const id = insert('sf_notifications', { customer_id: customerId, channel: 'whatsapp', kind, payload, sent_at: stamp() });
      try {
        await send(rest);
        sent++;
      } catch (error) {
        run('DELETE FROM sf_notifications WHERE id=?', id);
        console.error(error.message);
        failed++;
      }
    }
    return { sent, failed };
  }

  const onlineSchemes = () => all(
    `SELECT s.*, c.name AS customer_name, c.phone, c.whatsapp_opt_in,
       COUNT(i.id) AS count, COALESCE(SUM(i.amount), 0) AS paid,
       MAX(strftime('%Y-%m', i.created_at, '+330 minutes')) AS last_month
     FROM sf_online_schemes s JOIN sf_customers c ON c.id=s.customer_id
     LEFT JOIN sf_scheme_installments i ON i.online_scheme_id=s.id GROUP BY s.id ORDER BY s.id DESC`,
  ).map((s) => ({ ...s, due: s.status === 'active' && s.count < s.months && (s.last_month ?? '') < today().slice(0, 7) }));
  const schemesToRemind = () => onlineSchemes().filter((s) => s.due && canMessage(s))
    .map((s) => ({ customerId: s.customer_id, payload: s.number, scheme: s }));

  route('GET', '/api/sf/admin/schemes', 'admin', () => ({
    whatsapp: whatsappReady,
    to_remind: schemesToRemind().filter((r) => !wasSent('scheme_due', r.customerId, r.payload)).length,
    schemes: onlineSchemes(),
  }));

  route('POST', '/api/sf/admin/remind-schemes', 'admin', () => sendToAll('scheme_due', schemesToRemind(),
    ({ scheme }) => notifySchemeDue({ phone: scheme.phone, name: scheme.customer_name, whatsapp_opt_in: 1 }, scheme)));

  // ---- Today's rates by WhatsApp ----

  // Only prices saved today go out, so nobody is sent an old one under today's date.
  const ratesToday = () => ctx.currentRates().filter((r) => indiaDay(new Date(r.created_at)) === today());
  const rateReaders = () => all('SELECT * FROM sf_customers').filter(canMessage)
    .map((c) => ({ customerId: c.id, payload: today(), customer: c }));

  route('GET', '/api/sf/admin/notify-rates', 'admin', () => ({
    whatsapp: whatsappReady,
    saved_today: ratesToday().length > 0,
    to_send: rateReaders().filter((r) => !wasSent('daily_rates', r.customerId, r.payload)).length,
  }));
  route('POST', '/api/sf/admin/notify-rates', 'admin', () => {
    const rates = ratesToday();
    if (!rates.length) throw conflict("Save today's metal rates before sending them");
    return sendToAll('daily_rates', rateReaders(), ({ customer }) => notifyDailyRates([customer], rates));
  });

  // ---- Appointments ----

  route('POST', '/api/sf/appointments', 'public', ({ body, req }) => {
    const c = requireSfCustomer(req);
    const scheduledAt = text(body.scheduledAt, 'Date and time', { max: 19 });
    const [bookedDay, time] = scheduledAt.split('T');
    if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(time ?? '') || day(bookedDay, 'Date') < today()) throw bad('Choose a day and time that is still to come');
    const id = insert('sf_appointments', {
      customer_id: c.id,
      kind: oneOf(body.kind ?? 'in_store', ['in_store', 'video_call'], 'Type'),
      scheduled_at: scheduledAt,
      note: optional(body.note, 'Note', 500),
      status: 'pending',
      created_at: stamp(),
    });
    return { id };
  });

  route('GET', '/api/sf/appointments', 'public', ({ req }) => {
    const c = requireSfCustomer(req);
    return {
      appointments: all('SELECT * FROM sf_appointments WHERE customer_id=? ORDER BY scheduled_at', c.id),
    };
  });

  // Times are kept as the showroom's own clock time, such as 2026-05-01T15:00:00.
  route('GET', '/api/sf/admin/appointments', 'admin', () => ({
    today: today(),
    appointments: all(
      `SELECT a.*, c.name AS customer_name, c.phone AS customer_phone FROM sf_appointments a
       JOIN sf_customers c ON c.id=a.customer_id
       ORDER BY substr(a.scheduled_at, 1, 10) >= ? DESC, a.scheduled_at DESC LIMIT 500`, today(),
    ),
  }));

  const setAppointment = (id, from, status) => {
    const booking = ctx.must('sf_appointments', id, 'Booking');
    if (!from.includes(booking.status)) throw conflict(`This booking is already ${booking.status}`);
    run('UPDATE sf_appointments SET status=? WHERE id=?', status, booking.id);
    return { ok: true };
  };
  route('POST', '/api/sf/admin/appointments/:id/confirm', 'admin', ({ params }) => setAppointment(params[0], ['pending'], 'confirmed'));
  route('POST', '/api/sf/admin/appointments/:id/cancel', 'admin', ({ params }) => setAppointment(params[0], ['pending', 'confirmed'], 'cancelled'));

  // ---- Pincode management (admin) ----

  route('GET', '/api/sf/admin/pincodes', 'admin', () => ({
    pincodes: all('SELECT * FROM sf_pincodes ORDER BY pincode'),
  }));

  route('POST', '/api/sf/admin/pincodes', 'admin', ({ body }) => {
    const pincode = text(body.pincode, 'Pincode', { max: 6 });
    if (!/^\d{6}$/.test(pincode)) throw bad(`${pincode} is not a 6-digit pincode`);
    run(
      `INSERT INTO sf_pincodes (pincode, serviceable, courier, cod_available)
       VALUES (?,?,?,?) ON CONFLICT(pincode) DO UPDATE SET
       serviceable=excluded.serviceable, courier=excluded.courier, cod_available=excluded.cod_available`,
      pincode,
      body.serviceable ? 1 : 0,
      optional(body.courier, 'Courier', 60),
      body.cod ? 1 : 0,
    );
    return { ok: true };
  });
}
