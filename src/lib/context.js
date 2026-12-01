// Shared helpers handed to every module: queries, numbering, ledger posting and customers.
import { transaction } from '../db.js';
import { financialYear, indiaDay } from '../billing.js';
import { HttpError, bad, conflict, text, optional, day } from './input.js';

// Chart of accounts: code -> [name, type].
export const ACCOUNTS = {
  1000: ['Cash', 'asset'], 1010: ['Bank', 'asset'], 1100: ['Customer dues', 'asset'],
  1200: ['Jewellery stock', 'asset'], 1210: ['Old gold and workshop metal', 'asset'],
  1220: ['Gold loans given', 'asset'], 1230: ['Staff advances', 'asset'], 1300: ['Input GST', 'asset'],
  2000: ['Supplier dues', 'liability'], 2100: ['CGST payable', 'liability'], 2101: ['SGST payable', 'liability'],
  2102: ['IGST payable', 'liability'], 2200: ['Order advances', 'liability'], 2300: ['Scheme deposits', 'liability'],
  2400: ['Karigar dues', 'liability'], 3000: ['Owner capital and opening stock', 'equity'],
  4000: ['Jewellery sales', 'income'], 4010: ['Repair income', 'income'], 4020: ['Loan interest', 'income'],
  4090: ['Other income', 'income'], 5000: ['Cost of goods sold', 'expense'], 5100: ['Stock written off', 'expense'],
  5200: ['Karigar labour', 'expense'], 5300: ['Salaries', 'expense'], 5310: ['Sales commission', 'expense'],
  5400: ['Scheme bonus', 'expense'], 5500: ['Rent', 'expense'], 5510: ['Utilities', 'expense'],
  5520: ['Marketing', 'expense'], 5590: ['Other expenses', 'expense'], 5900: ['Round off', 'expense'],
};
export const cashAccount = (mode) => (mode === 'Cash' ? '1000' : '1010');

// Cash receipt and identity limits for Indian retail. Confirm current rules with your accountant.
export const CASH_DAY_LIMIT = 200000_00; // cash from one customer in a day must stay below this
export const PAN_REQUIRED_ABOVE = 200000_00;

export const SHOP_KEYS = ['shop_name', 'shop_address', 'shop_phone', 'shop_gstin', 'invoice_terms'];

export function createContext(db, now) {
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const insert = (table, row) => {
    const keys = Object.keys(row);
    return Number(run(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
      ...Object.values(row)).lastInsertRowid);
  };
  const stamp = () => now().toISOString();
  const today = () => indiaDay(now());
  const must = (table, id, label) => {
    const row = one(`SELECT * FROM ${table} WHERE id = ?`, Number(id) || 0);
    if (!row) throw new HttpError(404, `${label} not found`);
    return row;
  };
  const unique = (work, message) => {
    try {
      return work();
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) throw conflict(message);
      throw error;
    }
  };
  // Numbers are issued from a counter and are never reused.
  function nextNumber(kind, yearly = false) {
    const prefix = yearly ? `${kind}/${financialYear(now())}/` : `${kind}-`;
    const { last } = one(`INSERT INTO counters (prefix, last) VALUES (?, 1)
      ON CONFLICT(prefix) DO UPDATE SET last = last + 1 RETURNING last`, prefix);
    return prefix + String(last).padStart(4, '0');
  }

  // Double entry. lines: [account, debit, credit]. A negative amount moves to the other side.
  function post(user, { memo, refType, refId = null, invoiceId = null, reverses = null, lines }) {
    const clean = lines
      .map(([account, debit, credit]) => {
        const net = debit - credit;
        return [String(account), net > 0 ? net : 0, net < 0 ? -net : 0];
      })
      .filter(([, debit, credit]) => debit || credit);
    if (!clean.length) return null;
    const difference = clean.reduce((sum, [, d, c]) => sum + d - c, 0);
    if (difference !== 0 || clean.some(([a]) => !ACCOUNTS[a])) throw new Error(`Unbalanced entry: ${memo}`);
    const id = insert('journal', {
      day: today(), memo, ref_type: refType, ref_id: refId, invoice_id: invoiceId, reverses,
      created_at: stamp(), created_by: user.id,
    });
    for (const [account, debit, credit] of clean) insert('journal_lines', { journal_id: id, account, debit, credit });
    return id;
  }
  function reverse(user, entry, memo) {
    post(user, {
      memo, refType: entry.ref_type, refId: entry.ref_id, invoiceId: entry.invoice_id, reverses: entry.id,
      lines: all('SELECT * FROM journal_lines WHERE journal_id = ?', entry.id).map((l) => [l.account, l.credit, l.debit]),
    });
  }
  const balance = (account) =>
    one('SELECT COALESCE(SUM(debit - credit), 0) AS n FROM journal_lines WHERE account = ?', account).n;

  function readCustomer(body) {
    const gstin = optional(body.gstin, 'GSTIN', 15).toUpperCase();
    const pan = optional(body.pan, 'PAN', 10).toUpperCase();
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw bad('PAN must look like ABCDE1234F');
    return {
      name: text(body.name, 'Customer name'),
      phone: optional(body.phone, 'Phone', 15).replace(/[\s-]/g, ''),
      address: optional(body.address, 'Address', 300), gstin, pan,
      birthday: day(body.birthday, 'Birthday', { required: false }),
      anniversary: day(body.anniversary, 'Anniversary', { required: false }),
      notes: optional(body.notes, 'Notes', 500),
    };
  }
  // Match on phone number; fill in any details the shop did not have yet.
  function findOrCreateCustomer(body) {
    const input = readCustomer(body);
    const existing = input.phone ? one('SELECT * FROM customers WHERE phone = ?', input.phone) : null;
    if (!existing) {
      const id = insert('customers', { ...input, created_at: stamp() });
      return must('customers', id, 'Customer');
    }
    for (const key of ['address', 'gstin', 'pan']) {
      if (input[key]) run(`UPDATE customers SET ${key} = ? WHERE id = ?`, input[key], existing.id);
    }
    return must('customers', existing.id, 'Customer');
  }

  function cashReceivedToday(customerId) {
    const sources = [
      `SELECT p.amount, p.created_at FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
        WHERE i.customer_id = ? AND p.mode = 'Cash' AND i.cancelled_at IS NULL`,
      `SELECT a.amount, a.created_at FROM order_advances a JOIN orders o ON o.id = a.order_id
        WHERE o.customer_id = ? AND a.mode = 'Cash'`,
      `SELECT s.amount, s.created_at FROM scheme_installments s JOIN schemes c ON c.id = s.scheme_id
        WHERE c.customer_id = ? AND s.mode = 'Cash'`,
      `SELECT p.interest + p.principal AS amount, p.created_at FROM loan_payments p JOIN loans l ON l.id = p.loan_id
        WHERE l.customer_id = ? AND p.mode = 'Cash'`,
    ];
    return sources.reduce((sum, sql) => sum + one(
      `SELECT COALESCE(SUM(amount), 0) AS n FROM (${sql}) WHERE date(created_at, '+330 minutes') = ?`,
      customerId, today()).n, 0);
  }
  function checkCash(customerId, amount) {
    if (cashReceivedToday(customerId) + amount >= CASH_DAY_LIMIT) {
      throw bad('Cash from one customer must stay below ₹2,00,000 a day. Take the rest by card, UPI or bank transfer.');
    }
  }

  const shopSettings = () => {
    const saved = Object.fromEntries(all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
    return {
      ...Object.fromEntries(SHOP_KEYS.map((k) => [k, saved[k] ?? ''])),
      repair_gst_percent: Number(saved.repair_gst_percent ?? 18),
      low_stock_level: Number(saved.low_stock_level ?? 3),
    };
  };
  const currentRates = () =>
    all('SELECT purity, paise_per_gram, source, created_at FROM rates WHERE id IN (SELECT MAX(id) FROM rates GROUP BY purity)');
  const rateMap = () => Object.fromEntries(currentRates().map((r) => [r.purity, r.paise_per_gram]));

  return {
    db, all, one, run, insert, now, stamp, today, must, unique, nextNumber, post, reverse, balance,
    readCustomer, findOrCreateCustomer, checkCash, shopSettings, currentRates, rateMap,
    tx: (work) => transaction(db, work),
  };
}
