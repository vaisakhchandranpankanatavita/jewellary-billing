export const SCHEMA = `
CREATE TABLE IF NOT EXISTS sf_collections (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
INSERT OR IGNORE INTO sf_collections (slug, name, sort_order) VALUES
  ('gold','Gold Jewellery',1), ('diamond','Diamond Jewellery',2), ('bridal','Bridal Collection',3),
  ('temple','Temple Jewellery',4), ('daily-wear','Daily Wear',5), ('men','Men''s Collection',6), ('kids','Kids Collection',7);

CREATE TABLE IF NOT EXISTS sf_products (
  id INTEGER PRIMARY KEY,
  item_id INTEGER REFERENCES items(id),
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  short_desc TEXT NOT NULL DEFAULT '',
  full_desc TEXT NOT NULL DEFAULT '',
  collection_id INTEGER REFERENCES sf_collections(id),
  occasion TEXT NOT NULL DEFAULT '',
  metal TEXT NOT NULL DEFAULT 'gold',
  purity TEXT NOT NULL DEFAULT '22K',
  gross_weight REAL NOT NULL DEFAULT 0,
  net_weight REAL NOT NULL DEFAULT 0,
  making_type TEXT NOT NULL DEFAULT 'per_gram',
  making_value REAL NOT NULL DEFAULT 0,
  stone_value INTEGER NOT NULL DEFAULT 0,
  diamond_carat REAL NOT NULL DEFAULT 0,
  diamond_colour TEXT NOT NULL DEFAULT '',
  diamond_clarity TEXT NOT NULL DEFAULT '',
  diamond_cert TEXT NOT NULL DEFAULT '',
  diamond_cert_url TEXT NOT NULL DEFAULT '',
  bis_hallmark INTEGER NOT NULL DEFAULT 0,
  huid TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  featured INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_product_media (
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES sf_products(id),
  kind TEXT NOT NULL DEFAULT 'image',
  url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- Uploaded photos live in the database, so updates keep them and the backup includes them.
-- AUTOINCREMENT: browsers cache a photo by its number for good, so a number is never used again.
CREATE TABLE IF NOT EXISTS sf_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_product_collections (
  product_id INTEGER NOT NULL REFERENCES sf_products(id),
  collection_id INTEGER NOT NULL REFERENCES sf_collections(id),
  PRIMARY KEY (product_id, collection_id)
);

CREATE TABLE IF NOT EXISTS sf_customers (
  id INTEGER PRIMARY KEY,
  shop_customer_id INTEGER REFERENCES customers(id),
  phone TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  google_id TEXT NOT NULL DEFAULT '',
  pan TEXT NOT NULL DEFAULT '',
  address_line TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL DEFAULT '',
  whatsapp_opt_in INTEGER NOT NULL DEFAULT 1,
  email_opt_in INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_otp (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sf_sessions (
  token TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_wishlist (
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  product_id INTEGER NOT NULL REFERENCES sf_products(id),
  added_at TEXT NOT NULL,
  PRIMARY KEY (customer_id, product_id)
);

CREATE TABLE IF NOT EXISTS sf_cart (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER REFERENCES sf_customers(id),
  session_key TEXT NOT NULL DEFAULT '',
  product_id INTEGER NOT NULL REFERENCES sf_products(id),
  quantity INTEGER NOT NULL DEFAULT 1,
  rate_snapshot INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_orders (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','packed','dispatched','delivered','cancelled','returned')),
  fulfillment TEXT NOT NULL DEFAULT 'ship' CHECK (fulfillment IN ('ship','pickup')),
  ship_name TEXT NOT NULL DEFAULT '',
  ship_phone TEXT NOT NULL DEFAULT '',
  ship_line TEXT NOT NULL DEFAULT '',
  ship_city TEXT NOT NULL DEFAULT '',
  ship_state TEXT NOT NULL DEFAULT '',
  ship_pincode TEXT NOT NULL DEFAULT '',
  razorpay_order_id TEXT NOT NULL DEFAULT '',
  razorpay_payment_id TEXT NOT NULL DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending','paid','failed','refunded')),
  payment_mode TEXT NOT NULL DEFAULT '',
  pan TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0,
  coupon_code TEXT NOT NULL DEFAULT '',
  coupon_discount INTEGER NOT NULL DEFAULT 0,
  shipping INTEGER NOT NULL DEFAULT 0,
  taxable INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  invoice_number TEXT NOT NULL DEFAULT '',
  invoice_sent_at TEXT NOT NULL DEFAULT '',
  courier TEXT NOT NULL DEFAULT '',
  tracking_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  confirmed_at TEXT NOT NULL DEFAULT '',
  dispatched_at TEXT NOT NULL DEFAULT '',
  delivered_at TEXT NOT NULL DEFAULT '',
  cancelled_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sf_order_lines (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES sf_orders(id),
  product_id INTEGER NOT NULL REFERENCES sf_products(id),
  name TEXT NOT NULL,
  purity TEXT NOT NULL DEFAULT '',
  net_weight REAL NOT NULL DEFAULT 0,
  rate_paise INTEGER NOT NULL DEFAULT 0,
  making_type TEXT NOT NULL DEFAULT 'flat',
  making_value REAL NOT NULL DEFAULT 0,
  stone_value INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL DEFAULT 0,
  total_price INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sf_coupons (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL DEFAULT 'percent' CHECK (kind IN ('percent','flat','free_shipping')),
  value INTEGER NOT NULL DEFAULT 0,
  min_order INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL DEFAULT 0,
  uses INTEGER NOT NULL DEFAULT 0,
  valid_from TEXT NOT NULL DEFAULT '',
  valid_to TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sf_online_schemes (
  id INTEGER PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  shop_scheme_id INTEGER REFERENCES schemes(id),
  monthly INTEGER NOT NULL,
  months INTEGER NOT NULL,
  bonus INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','redeemed','closed','pending_link')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_scheme_installments (
  id INTEGER PRIMARY KEY,
  online_scheme_id INTEGER NOT NULL REFERENCES sf_online_schemes(id),
  amount INTEGER NOT NULL,
  razorpay_payment_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

-- One row per scheme payment started. scheme_id stays empty until the first month is paid.
CREATE TABLE IF NOT EXISTS sf_scheme_payments (
  razorpay_order_id TEXT PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  scheme_id INTEGER REFERENCES sf_online_schemes(id),
  monthly INTEGER NOT NULL,
  months INTEGER NOT NULL,
  razorpay_payment_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_appointments (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  kind TEXT NOT NULL DEFAULT 'in_store' CHECK (kind IN ('in_store','video_call')),
  scheduled_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sf_notifications (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES sf_customers(id),
  channel TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '',
  sent_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent'
);

CREATE TABLE IF NOT EXISTS sf_pincodes (
  pincode TEXT PRIMARY KEY,
  serviceable INTEGER NOT NULL DEFAULT 1,
  courier TEXT NOT NULL DEFAULT '',
  cod_available INTEGER NOT NULL DEFAULT 0
);
`;
