import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Money is integer paise. Weight is integer milligrams. Percentages are stored x100.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','staff')), active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS counters (prefix TEXT PRIMARY KEY, last INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS branches (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE);
INSERT OR IGNORE INTO branches (id, name) VALUES (1, 'Main showroom');

CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY, purity TEXT NOT NULL, paise_per_gram INTEGER NOT NULL CHECK (paise_per_gram > 0),
  source TEXT NOT NULL, created_at TEXT NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id));

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '', pan TEXT NOT NULL DEFAULT '', birthday TEXT NOT NULL DEFAULT '',
  anniversary TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS customers_phone ON customers(phone) WHERE phone <> '';

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), bill_no TEXT NOT NULL,
  bill_date TEXT NOT NULL, taxable INTEGER NOT NULL, gst INTEGER NOT NULL, total INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE (supplier_id, bill_no));
CREATE TABLE IF NOT EXISTS supplier_payments (
  id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id), amount INTEGER NOT NULL,
  mode TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, tag TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, category TEXT NOT NULL,
  purity TEXT NOT NULL, huid TEXT NOT NULL DEFAULT '', gross_mg INTEGER NOT NULL CHECK (gross_mg > 0),
  net_mg INTEGER NOT NULL CHECK (net_mg > 0 AND net_mg <= gross_mg), wastage_bp INTEGER NOT NULL DEFAULT 0,
  making_type TEXT NOT NULL, making_value INTEGER NOT NULL CHECK (making_value >= 0),
  stone_paise INTEGER NOT NULL DEFAULT 0, stone_details TEXT NOT NULL DEFAULT '',
  cost_paise INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL, purchase_id INTEGER REFERENCES purchases(id),
  branch_id INTEGER NOT NULL DEFAULT 1 REFERENCES branches(id),
  status TEXT NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock','sold','removed')),
  removed_reason TEXT, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS stock_checks (
  id INTEGER PRIMARY KEY, branch_id INTEGER NOT NULL REFERENCES branches(id), started_at TEXT NOT NULL,
  closed_at TEXT, expected INTEGER, found INTEGER, missing_tags TEXT);
CREATE TABLE IF NOT EXISTS stock_scans (
  check_id INTEGER NOT NULL REFERENCES stock_checks(id), item_id INTEGER NOT NULL REFERENCES items(id),
  PRIMARY KEY (check_id, item_id));

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK (kind IN ('sale','service')),
  created_at TEXT NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id),
  branch_id INTEGER NOT NULL REFERENCES branches(id), customer_id INTEGER NOT NULL REFERENCES customers(id),
  customer_snapshot TEXT NOT NULL, shop_snapshot TEXT NOT NULL, inter_state INTEGER NOT NULL,
  tax_percent REAL NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, taxable INTEGER NOT NULL,
  cgst INTEGER NOT NULL, sgst INTEGER NOT NULL, igst INTEGER NOT NULL, round_off INTEGER NOT NULL,
  total INTEGER NOT NULL, cancelled_at TEXT, cancelled_by INTEGER REFERENCES users(id), cancel_reason TEXT);
CREATE TABLE IF NOT EXISTS invoice_lines (
  id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), item_id INTEGER REFERENCES items(id),
  tag TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, hsn TEXT NOT NULL, purity TEXT NOT NULL DEFAULT '',
  huid TEXT NOT NULL DEFAULT '', gross_mg INTEGER NOT NULL DEFAULT 0, net_mg INTEGER NOT NULL DEFAULT 0,
  rate_paise INTEGER NOT NULL DEFAULT 0, metal INTEGER NOT NULL DEFAULT 0, wastage INTEGER NOT NULL DEFAULT 0,
  making INTEGER NOT NULL DEFAULT 0, stone INTEGER NOT NULL DEFAULT 0, amount INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invoice_payments (
  id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), mode TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0), note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS old_gold (
  id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), description TEXT NOT NULL,
  gross_mg INTEGER NOT NULL, net_mg INTEGER NOT NULL, fineness_bp INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL, value INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS estimates (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id), customer_name TEXT NOT NULL, data TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS karigars (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, phone TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS karigar_entries (
  id INTEGER PRIMARY KEY, karigar_id INTEGER NOT NULL REFERENCES karigars(id),
  type TEXT NOT NULL CHECK (type IN ('issue','receive','payment')), weight_mg INTEGER NOT NULL DEFAULT 0,
  fineness_bp INTEGER NOT NULL DEFAULT 0, wastage_mg INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id),
  description TEXT NOT NULL, purity TEXT NOT NULL, weight_mg INTEGER NOT NULL DEFAULT 0,
  estimate INTEGER NOT NULL DEFAULT 0, due_date TEXT NOT NULL, karigar_id INTEGER REFERENCES karigars(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','ready','delivered','cancelled')),
  invoice_id INTEGER REFERENCES invoices(id), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_advances (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL,
  mode TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS repairs (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id),
  article TEXT NOT NULL, weight_mg INTEGER NOT NULL, work TEXT NOT NULL, charge INTEGER NOT NULL DEFAULT 0,
  due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'received'
    CHECK (status IN ('received','in_progress','ready','delivered','cancelled')),
  invoice_id INTEGER REFERENCES invoices(id), created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS schemes (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id),
  monthly INTEGER NOT NULL, months INTEGER NOT NULL, bonus INTEGER NOT NULL, start_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','redeemed','closed')),
  invoice_id INTEGER REFERENCES invoices(id), created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scheme_installments (
  id INTEGER PRIMARY KEY, scheme_id INTEGER NOT NULL REFERENCES schemes(id), amount INTEGER NOT NULL,
  mode TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS loans (
  id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, customer_id INTEGER NOT NULL REFERENCES customers(id),
  pledge TEXT NOT NULL, gross_mg INTEGER NOT NULL, net_mg INTEGER NOT NULL, purity TEXT NOT NULL,
  value INTEGER NOT NULL, principal INTEGER NOT NULL, outstanding INTEGER NOT NULL, rate_bp INTEGER NOT NULL,
  interest_due INTEGER NOT NULL DEFAULT 0, interest_from TEXT NOT NULL, start_date TEXT NOT NULL,
  due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  closed_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS loan_payments (
  id INTEGER PRIMARY KEY, loan_id INTEGER NOT NULL REFERENCES loans(id), interest INTEGER NOT NULL,
  principal INTEGER NOT NULL, mode TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', job TEXT NOT NULL DEFAULT '',
  salary INTEGER NOT NULL, commission_bp INTEGER NOT NULL DEFAULT 0, user_id INTEGER UNIQUE REFERENCES users(id));
CREATE TABLE IF NOT EXISTS attendance (
  employee_id INTEGER NOT NULL REFERENCES employees(id), day TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present','half','leave','absent')), PRIMARY KEY (employee_id, day));
CREATE TABLE IF NOT EXISTS staff_advances (
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), amount INTEGER NOT NULL,
  mode TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payslips (
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id), month TEXT NOT NULL,
  salary INTEGER NOT NULL, deduction INTEGER NOT NULL, commission INTEGER NOT NULL,
  recovery INTEGER NOT NULL, net INTEGER NOT NULL, mode TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE (employee_id, month));

CREATE TABLE IF NOT EXISTS journal (
  id INTEGER PRIMARY KEY, day TEXT NOT NULL, memo TEXT NOT NULL, ref_type TEXT NOT NULL, ref_id INTEGER,
  invoice_id INTEGER REFERENCES invoices(id), reverses INTEGER REFERENCES journal(id),
  created_at TEXT NOT NULL, created_by INTEGER NOT NULL REFERENCES users(id));
CREATE TABLE IF NOT EXISTS journal_lines (
  id INTEGER PRIMARY KEY, journal_id INTEGER NOT NULL REFERENCES journal(id), account TEXT NOT NULL,
  debit INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, user TEXT NOT NULL, action TEXT NOT NULL);
`;

// Financial records are permanent: corrections are new entries, never deletions or rewrites.
const NO_DELETE = ['invoices', 'invoice_lines', 'invoice_payments', 'old_gold', 'journal', 'journal_lines', 'activity'];
const NO_UPDATE = ['invoice_lines', 'invoice_payments', 'journal', 'journal_lines', 'activity'];

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  for (const [verb, tables] of [['DELETE', NO_DELETE], ['UPDATE', NO_UPDATE]]) {
    for (const table of tables) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_no_${verb.toLowerCase()} BEFORE ${verb} ON ${table}
               BEGIN SELECT RAISE(ABORT, '${table} records are permanent'); END;`);
    }
  }
  return db;
}

export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
