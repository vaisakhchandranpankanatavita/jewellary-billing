import { randomBytes } from 'node:crypto';
import { indiaDay, GST_PERCENT } from '../billing.js';
import { HttpError, bad, conflict, text, optional, oneOf, money, positiveMoney, scaled, day } from '../lib/input.js';
import { livePrice } from './pricing.js';
import { createOrder, verifySignature, checkoutOptions } from './razorpay.js';
import { sendOtp, notifyOrderConfirmed, notifyOrderDispatched, notifyOrderDelivered, notifySchemeDue } from './notify.js';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const OTP_MS = 10 * 60 * 1000;

export default function storefront(db, ctx, route) {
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
    return { ...product, pricing: livePrice(product, rates) };
  }

  function fullProduct(id) {
    const p = one('SELECT * FROM sf_products WHERE id = ? AND active = 1', Number(id));
    if (!p) throw new HttpError(404, 'Product not found');
    const media = all('SELECT * FROM sf_product_media WHERE product_id = ? ORDER BY sort_order', p.id);
    const collections = all(
      `SELECT c.slug, c.name FROM sf_collections c
       JOIN sf_product_collections pc ON pc.collection_id = c.id WHERE pc.product_id = ?`, p.id,
    );
    return { ...productWithPricing(p), media, collections };
  }

  // ---- Catalogue (public) ----

  route('GET', '/api/sf/collections', 'public', () => ({
    collections: all('SELECT * FROM sf_collections WHERE active = 1 ORDER BY sort_order'),
  }));

  route('GET', '/api/sf/products', 'public', ({ query }) => {
    const wheres = ['p.active = 1'];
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
    const pincode = text(query.get('pincode') ?? '', 'Pincode', { max: 6 });
    const row = one('SELECT * FROM sf_pincodes WHERE pincode = ?', pincode);
    return { serviceable: row?.serviceable ?? 0, courier: row?.courier ?? '', cod: row?.cod_available ?? 0 };
  });

  // ---- Auth ----

  route('POST', '/api/sf/otp/send', 'public', async ({ body }) => {
    const phone = text(body.phone, 'Phone', { max: 15 }).replace(/\s/g, '');
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expires_at = new Date(Date.now() + OTP_MS).toISOString();
    run('DELETE FROM sf_otp WHERE phone = ?', phone);
    insert('sf_otp', { phone, code, expires_at, used: 0 });
    await sendOtp(phone, code);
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
    const token = randomBytes(32).toString('hex');
    insert('sf_sessions', { token, customer_id: customer.id, expires_at: new Date(Date.now() + SESSION_MS).toISOString() });
    res.setHeader('Set-Cookie', `sfsid=${token}; HttpOnly; SameSite=Strict; Path=/`);
    return { customer: publicCustomer(customer) };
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
    whatsapp_opt_in: c.whatsapp_opt_in, email_opt_in: c.email_opt_in,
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
      pan: optional(body.pan, 'PAN', 10).toUpperCase(),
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
    const rates = ctx.rateMap();
    return { wishlist: rows.map((p) => ({ ...p, pricing: livePrice(p, rates) })) };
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
    const product = one('SELECT * FROM sf_products WHERE id = ? AND active = 1', Number(body.productId));
    if (!product) throw new HttpError(404, 'Product not found');
    const rates = ctx.rateMap();
    const { total_price } = livePrice(product, rates);
    const where = customer_id ? 'customer_id = ?' : 'session_key = ?';
    const arg = customer_id ?? session_key;
    const existing = one(`SELECT id FROM sf_cart WHERE ${where} AND product_id = ?`, arg, product.id);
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

  function cartTotal(cartItems, rateMap, coupon) {
    const subtotal = cartItems.reduce((s, i) => s + livePrice(i, rateMap).base_price * i.quantity, 0);
    let couponDiscount = 0;
    if (coupon) {
      if (coupon.kind === 'percent') couponDiscount = Math.round((subtotal * coupon.value) / 10000);
      else if (coupon.kind === 'flat') couponDiscount = Math.min(coupon.value, subtotal);
    }
    const taxable = subtotal - couponDiscount;
    const gst = Math.round((taxable * GST_PERCENT) / 100);
    const shipping = coupon?.kind === 'free_shipping' ? 0 : (subtotal > 1000000 ? 0 : 15000);
    const total = taxable + gst + shipping;
    return { subtotal, couponDiscount, taxable, gst, shipping, total };
  }

  route('POST', '/api/sf/checkout/init', 'public', async ({ body, req }) => {
    const c = requireSfCustomer(req);
    const { customer_id, session_key } = cartKey(req, c);
    const where = customer_id ? 'customer_id = ?' : 'session_key = ?';
    const cartItems = all(
      `SELECT ci.*, p.purity, p.net_weight, p.making_type, p.making_value, p.stone_value
       FROM sf_cart ci JOIN sf_products p ON p.id=ci.product_id WHERE ci.${where}`,
      customer_id ?? session_key,
    );
    if (!cartItems.length) throw bad('Your cart is empty');

    const pincode = text(body.pincode ?? c.pincode, 'Pincode', { max: 6 });
    const fulfillment = oneOf(body.fulfillment ?? 'ship', ['ship', 'pickup'], 'Fulfillment');
    if (fulfillment === 'ship') {
      const pin = one('SELECT * FROM sf_pincodes WHERE pincode = ?', pincode);
      if (!pin?.serviceable) throw bad(`We don't deliver to pincode ${pincode} yet`);
    }

    let coupon = null;
    if (body.couponCode) {
      coupon = one('SELECT * FROM sf_coupons WHERE code = ? AND active = 1', text(body.couponCode, 'Coupon'));
      if (!coupon) throw bad('Coupon code not found or expired');
      const now = today();
      if (coupon.valid_from && now < coupon.valid_from) throw bad('Coupon not active yet');
      if (coupon.valid_to && now > coupon.valid_to) throw bad('Coupon has expired');
      if (coupon.max_uses && coupon.uses >= coupon.max_uses) throw bad('Coupon usage limit reached');
    }

    const rates = ctx.rateMap();
    const totals = cartTotal(cartItems, rates, coupon);

    if (totals.total >= 20000000 && !c.pan) throw bad('Add your PAN for orders of ₹2,00,000 or more');

    const number = nextOrderNumber();
    const rzOrder = await createOrder({ amount: totals.total, receipt: number });

    const orderId = insert('sf_orders', {
      number, customer_id: c.id, fulfillment,
      ship_name: optional(body.ship_name, 'Name'),
      ship_phone: optional(body.ship_phone, 'Phone', 15),
      ship_line: optional(body.ship_line, 'Address'),
      ship_city: optional(body.ship_city, 'City', 60),
      ship_state: optional(body.ship_state, 'State', 60),
      ship_pincode: pincode,
      pan: c.pan,
      razorpay_order_id: rzOrder.id,
      coupon_code: coupon?.code ?? '',
      coupon_discount: totals.couponDiscount,
      subtotal: totals.subtotal,
      shipping: totals.shipping,
      taxable: totals.taxable,
      cgst: c.state?.toUpperCase() === 'KERALA' ? Math.floor(totals.gst / 2) : 0,
      sgst: c.state?.toUpperCase() === 'KERALA' ? totals.gst - Math.floor(totals.gst / 2) : 0,
      igst: c.state?.toUpperCase() !== 'KERALA' ? totals.gst : 0,
      total: totals.total,
      created_at: stamp(),
    });

    for (const item of cartItems) {
      const pricing = livePrice(item, rates);
      insert('sf_order_lines', {
        order_id: orderId, product_id: item.product_id,
        name: item.name, purity: item.purity, net_weight: item.net_weight,
        rate_paise: pricing.rate_per_gram,
        making_type: item.making_type, making_value: item.making_value,
        stone_value: item.stone_value, quantity: item.quantity,
        unit_price: pricing.base_price, total_price: pricing.base_price * item.quantity,
      });
    }

    return {
      orderId, number,
      checkout: checkoutOptions({ razorpayOrderId: rzOrder.id, amount: totals.total, customerName: c.name, customerPhone: c.phone }),
      totals,
    };
  });

  route('POST', '/api/sf/checkout/confirm', 'public', async ({ body, req }) => {
    const c = requireSfCustomer(req);
    const order = one('SELECT * FROM sf_orders WHERE id = ? AND customer_id = ?', Number(body.orderId), c.id);
    if (!order) throw new HttpError(404, 'Order not found');
    if (order.payment_status === 'paid') return { order };

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
    if (!verifySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      throw bad('Payment verification failed');
    }

    const number = ctx.nextNumber('WINV');
    run(
      `UPDATE sf_orders SET payment_status='paid', razorpay_payment_id=?, payment_mode='Razorpay',
       status='confirmed', confirmed_at=?, invoice_number=? WHERE id=?`,
      razorpay_payment_id, stamp(), number, order.id,
    );

    if (order.coupon_code) run('UPDATE sf_coupons SET uses=uses+1 WHERE code=?', order.coupon_code);
    if (c.id) run('DELETE FROM sf_cart WHERE customer_id=?', c.id);

    const updated = one('SELECT * FROM sf_orders WHERE id=?', order.id);
    await notifyOrderConfirmed(c, updated).catch(() => {});

    return { order: updated };
  });

  // ---- Order history ----

  route('GET', '/api/sf/orders', 'public', ({ req }) => {
    const c = requireSfCustomer(req);
    const orders = all(
      `SELECT o.*, COUNT(l.id) AS items FROM sf_orders o
       LEFT JOIN sf_order_lines l ON l.order_id=o.id WHERE o.customer_id=? GROUP BY o.id ORDER BY o.id DESC`,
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
    run(`UPDATE sf_orders SET status='delivered', delivered_at=? WHERE id=?`, stamp(), order.id);
    const c = one('SELECT * FROM sf_customers WHERE id=?', order.customer_id);
    await notifyOrderDelivered(c, order).catch(() => {});
    return { ok: true };
  });

  route('GET', '/api/sf/admin/orders', 'admin', ({ query }) => {
    const status = query.get('status');
    const where = status ? 'WHERE o.status=?' : '';
    const args = status ? [status] : [];
    return {
      orders: all(
        `SELECT o.*, c.name AS customer_name, c.phone AS customer_phone FROM sf_orders o
         JOIN sf_customers c ON c.id=o.customer_id ${where} ORDER BY o.id DESC LIMIT 200`,
        ...args,
      ),
    };
  });

  // ---- Coupons (admin) ----

  route('GET', '/api/sf/coupons', 'admin', () => ({ coupons: all('SELECT * FROM sf_coupons ORDER BY id DESC') }));
  route('POST', '/api/sf/coupons', 'admin', ({ body }) => {
    const id = insert('sf_coupons', {
      code: text(body.code, 'Code', { max: 30 }).toUpperCase(),
      kind: oneOf(body.kind, ['percent', 'flat', 'free_shipping'], 'Kind'),
      value: money(body.value, 'Value'),
      min_order: money(body.minOrder ?? 0, 'Minimum order'),
      max_uses: scaled(body.maxUses ?? 0, 1, 'Max uses'),
      valid_from: optional(body.validFrom, 'Valid from', 10),
      valid_to: optional(body.validTo, 'Valid to', 10),
      active: 1, uses: 0,
    });
    return { id };
  });
  route('POST', '/api/sf/coupons/:id/toggle', 'admin', ({ params }) => {
    run('UPDATE sf_coupons SET active = 1-active WHERE id=?', Number(params[0]));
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

  route('GET', '/api/sf/admin/products', 'admin', () => ({
    products: all(
      `SELECT p.*, c.name AS collection FROM sf_products p
       LEFT JOIN sf_collections c ON c.id=p.collection_id ORDER BY p.id DESC`,
    ),
  }));

  route('POST', '/api/sf/admin/products', 'admin', ({ body }) => {
    const id = insert('sf_products', {
      item_id: body.itemId ? Number(body.itemId) : null,
      slug: text(body.slug, 'Slug', { max: 80 }),
      name: text(body.name, 'Name'),
      short_desc: optional(body.shortDesc, 'Short description'),
      full_desc: optional(body.fullDesc, 'Description', 5000),
      collection_id: body.collectionId ? Number(body.collectionId) : null,
      occasion: optional(body.occasion, 'Occasion', 60),
      metal: oneOf(body.metal ?? 'gold', ['gold', 'silver', 'platinum', 'diamond'], 'Metal'),
      purity: text(body.purity, 'Purity', { max: 10 }),
      gross_weight: Number(body.grossWeight ?? 0),
      net_weight: Number(body.netWeight ?? 0),
      making_type: oneOf(body.makingType ?? 'per_gram', ['per_gram', 'percent', 'flat'], 'Making type'),
      making_value: Number(body.makingValue ?? 0),
      stone_value: money(body.stoneValue ?? 0, 'Stone value'),
      diamond_carat: Number(body.diamondCarat ?? 0),
      diamond_colour: optional(body.diamondColour, 'Diamond colour', 10),
      diamond_clarity: optional(body.diamondClarity, 'Diamond clarity', 10),
      diamond_cert: optional(body.diamondCert, 'Certificate', 10),
      diamond_cert_url: optional(body.diamondCertUrl, 'Certificate URL'),
      bis_hallmark: body.bisHallmark ? 1 : 0,
      huid: optional(body.huid, 'HUID', 6).toUpperCase(),
      active: body.active ? 1 : 0,
      featured: body.featured ? 1 : 0,
      created_at: stamp(),
    });
    if (Array.isArray(body.collectionIds)) {
      for (const cid of body.collectionIds) {
        run('INSERT OR IGNORE INTO sf_product_collections (product_id, collection_id) VALUES (?,?)', id, Number(cid));
      }
    }
    return { id };
  });

  route('POST', '/api/sf/admin/products/:id/media', 'admin', ({ body, params }) => {
    const id = insert('sf_product_media', {
      product_id: Number(params[0]),
      kind: oneOf(body.kind ?? 'image', ['image', 'video'], 'Kind'),
      url: text(body.url, 'URL'),
      sort_order: scaled(body.sortOrder ?? 0, 1, 'Sort order'),
    });
    return { id };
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

  route('GET', '/api/sf/schemes', 'public', ({ req }) => {
    const c = requireSfCustomer(req);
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

  route('POST', '/api/sf/schemes', 'public', async ({ body, req }) => {
    const c = requireSfCustomer(req);
    if (!c.phone) throw bad('A scheme needs a phone number on your account');
    const monthly = positiveMoney(body.monthly, 'Monthly amount');
    const months = scaled(body.months, 1, 'Months', { min: 1, max: 11 });
    const bonus = money(body.bonus ?? 0, 'Bonus', { max: monthly });
    const rzOrder = await createOrder({ amount: monthly, receipt: `scheme-first` });
    const id = insert('sf_online_schemes', {
      number: sfNextSchemeNumber(), customer_id: c.id,
      monthly, months, bonus, start_date: today(), status: 'active', created_at: stamp(),
    });
    return {
      schemeId: id,
      checkout: checkoutOptions({ razorpayOrderId: rzOrder.id, amount: monthly, customerName: c.name, customerPhone: c.phone }),
    };
  });

  route('POST', '/api/sf/schemes/:id/pay', 'public', async ({ body, params, req }) => {
    const c = requireSfCustomer(req);
    const scheme = one('SELECT * FROM sf_online_schemes WHERE id=? AND customer_id=?', Number(params[0]), c.id);
    if (!scheme || scheme.status !== 'active') throw bad('Scheme not found or inactive');
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body;
    if (!verifySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      throw bad('Payment verification failed');
    }
    insert('sf_scheme_installments', {
      online_scheme_id: scheme.id, amount: scheme.monthly,
      razorpay_payment_id, created_at: stamp(),
    });
    return { ok: true };
  });

  route('GET', '/api/sf/admin/schemes', 'admin', () => ({
    schemes: all(
      `SELECT s.*, c.name AS customer_name, c.phone AS customer_phone FROM sf_online_schemes s
       JOIN sf_customers c ON c.id=s.customer_id ORDER BY s.id DESC`,
    ),
  }));

  // ---- Appointments ----

  route('POST', '/api/sf/appointments', 'public', ({ body, req }) => {
    const c = requireSfCustomer(req);
    const id = insert('sf_appointments', {
      customer_id: c.id,
      kind: oneOf(body.kind ?? 'in_store', ['in_store', 'video_call'], 'Type'),
      scheduled_at: text(body.scheduledAt, 'Date and time'),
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

  route('GET', '/api/sf/admin/appointments', 'admin', () => ({
    appointments: all(
      `SELECT a.*, c.name AS customer_name, c.phone AS customer_phone FROM sf_appointments a
       JOIN sf_customers c ON c.id=a.customer_id WHERE a.status='pending' ORDER BY a.scheduled_at`,
    ),
  }));

  route('POST', '/api/sf/admin/appointments/:id/confirm', 'admin', ({ params }) => {
    run('UPDATE sf_appointments SET status=? WHERE id=?', 'confirmed', Number(params[0]));
    return { ok: true };
  });

  // ---- Pincode management (admin) ----

  route('GET', '/api/sf/admin/pincodes', 'admin', () => ({
    pincodes: all('SELECT * FROM sf_pincodes ORDER BY pincode'),
  }));

  route('POST', '/api/sf/admin/pincodes', 'admin', ({ body }) => {
    const pincode = text(body.pincode, 'Pincode', { max: 6 });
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

  // ---- Daily rate broadcast (called by admin or a cron) ----

  route('POST', '/api/sf/admin/notify-rates', 'admin', async () => {
    const customers = all('SELECT * FROM sf_customers WHERE whatsapp_opt_in=1');
    const rates = ctx.currentRates();
    let sent = 0;
    for (const c of customers) {
      try {
        await import('./notify.js').then((m) => m.notifyDailyRates([c], rates));
        sent++;
      } catch {}
    }
    return { sent };
  });

  // ---- Scheme due reminders (called by admin or a cron) ----

  route('POST', '/api/sf/admin/remind-schemes', 'admin', async () => {
    const schemes = all(
      `SELECT s.*, c.phone, c.name AS customer_name, c.whatsapp_opt_in FROM sf_online_schemes s
       JOIN sf_customers c ON c.id=s.customer_id WHERE s.status='active'`,
    );
    let sent = 0;
    for (const s of schemes) {
      const count = one('SELECT COUNT(*) AS n FROM sf_scheme_installments WHERE online_scheme_id=?', s.id).n;
      if (count >= s.months) continue;
      const lastPaid = one(
        `SELECT substr(created_at,1,7) AS month FROM sf_scheme_installments WHERE online_scheme_id=? ORDER BY id DESC LIMIT 1`,
        s.id,
      );
      const thisMonth = today().slice(0, 7);
      if (lastPaid?.month === thisMonth) continue;
      try {
        await notifySchemeDue({ phone: s.phone, name: s.customer_name, whatsapp_opt_in: s.whatsapp_opt_in }, s);
        sent++;
      } catch {}
    }
    return { sent };
  });
}
