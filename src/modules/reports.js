// Dashboard and reports. Every report reads the same permanent records.
import { daysBetween } from '../billing.js';
import { bad, day, HttpError } from '../lib/input.js';
import { ACCOUNTS } from '../lib/context.js';

const IST_DAY = (column) => `date(${column}, '+330 minutes')`;

export function toCsv(columns, rows) {
  const cell = (value) => {
    let result = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(result) && Number.isNaN(Number(result))) result = `'${result}`; // formula injection
    return `"${result.replaceAll('"', '""')}"`;
  };
  const format = (value, type) => {
    if (value === null || value === undefined) return '';
    if (type === 'money') return (value / 100).toFixed(2);
    if (type === 'weight') return (value / 1000).toFixed(3);
    return value;
  };
  return [columns.map(([label]) => cell(label)), ...rows.map((r) => r.map((v, i) => cell(format(v, columns[i][1]))))]
    .map((row) => row.join(',')).join('\r\n');
}

export default function reports(ctx, route) {
  const { all, one, today, shopSettings, balance } = ctx;
  const table = (columns, rows, summary = []) => ({ columns, rows, summary });
  const rowsOf = (sql, keys, ...args) => all(sql, ...args).map((r) => keys.map((k) => r[k]));
  const total = (rows, index) => rows.reduce((s, r) => s + (r[index] ?? 0), 0);

  function accountTotals(from, to) {
    return all(`SELECT l.account, SUM(l.debit) AS debit, SUM(l.credit) AS credit FROM journal_lines l
      JOIN journal j ON j.id = l.journal_id WHERE j.day BETWEEN ? AND ? GROUP BY l.account ORDER BY l.account`, from, to);
  }

  const REPORTS = {
    sales: (from, to) => {
      const rows = rowsOf(`SELECT i.number, ${IST_DAY('i.created_at')} AS d, c.name, i.taxable,
          i.cgst + i.sgst + i.igst AS tax, i.total,
          CASE WHEN i.cancelled_at IS NULL THEN 'Valid' ELSE 'Cancelled: ' || i.cancel_reason END AS status
        FROM invoices i JOIN customers c ON c.id = i.customer_id
        WHERE ${IST_DAY('i.created_at')} BETWEEN ? AND ? ORDER BY i.id`,
        ['number', 'd', 'name', 'taxable', 'tax', 'total', 'status'], from, to);
      const valid = rows.filter((r) => r[6] === 'Valid');
      return table([['Bill no'], ['Date'], ['Customer'], ['Taxable', 'money'], ['GST', 'money'], ['Total', 'money'], ['Status']],
        rows, [['Valid bills', valid.length], ['Taxable value', total(valid, 3), 'money'],
          ['GST', total(valid, 4), 'money'], ['Sales', total(valid, 5), 'money']]);
    },
    gst: (from, to) => {
      const rows = rowsOf(`SELECT l.hsn, CASE WHEN i.customer_snapshot ->> 'gstin' <> '' THEN 'B2B' ELSE 'B2C' END AS type,
          i.tax_percent AS rate, COUNT(DISTINCT i.id) AS bills,
          CAST(ROUND(SUM(l.amount * 1.0 * i.taxable / NULLIF(i.subtotal, 0))) AS INTEGER) AS taxable,
          CAST(ROUND(SUM(l.amount * 1.0 * i.cgst / NULLIF(i.subtotal, 0))) AS INTEGER) AS cgst,
          CAST(ROUND(SUM(l.amount * 1.0 * i.sgst / NULLIF(i.subtotal, 0))) AS INTEGER) AS sgst,
          CAST(ROUND(SUM(l.amount * 1.0 * i.igst / NULLIF(i.subtotal, 0))) AS INTEGER) AS igst
        FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
        WHERE i.cancelled_at IS NULL AND ${IST_DAY('i.created_at')} BETWEEN ? AND ?
        GROUP BY l.hsn, type, rate ORDER BY l.hsn, type`,
        ['hsn', 'type', 'rate', 'bills', 'taxable', 'cgst', 'sgst', 'igst'], from, to);
      return table([['HSN / SAC'], ['Type'], ['GST %'], ['Bills'], ['Taxable', 'money'], ['CGST', 'money'],
        ['SGST', 'money'], ['IGST', 'money']], rows,
        [['Taxable value', total(rows, 4), 'money'], ['Total GST', total(rows, 5) + total(rows, 6) + total(rows, 7), 'money']]);
    },
    purchases: (from, to) => {
      const rows = rowsOf(`SELECT p.bill_no, p.bill_date, s.name, s.gstin, p.taxable, p.gst, p.total
        FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.bill_date BETWEEN ? AND ? ORDER BY p.bill_date`,
        ['bill_no', 'bill_date', 'name', 'gstin', 'taxable', 'gst', 'total'], from, to);
      return table([['Bill no'], ['Date'], ['Supplier'], ['GSTIN'], ['Taxable', 'money'], ['Input GST', 'money'],
        ['Total', 'money']], rows, [['Purchases', total(rows, 6), 'money'], ['Input GST', total(rows, 5), 'money']]);
    },
    collections: (from, to) => {
      const rows = rowsOf(`SELECT ${IST_DAY('p.created_at')} AS d, i.number, p.mode, p.note, p.amount,
          CASE WHEN i.cancelled_at IS NULL THEN 'Received' ELSE 'Reversed' END AS status
        FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
        WHERE ${IST_DAY('p.created_at')} BETWEEN ? AND ? ORDER BY p.id`,
        ['d', 'number', 'mode', 'note', 'amount', 'status'], from, to);
      return table([['Date'], ['Bill no'], ['Mode'], ['Reference'], ['Amount', 'money'], ['Status']], rows,
        [['Received', total(rows.filter((r) => r[5] === 'Received'), 4), 'money']]);
    },
    oldgold: (from, to) => {
      const rows = rowsOf(`SELECT ${IST_DAY('g.created_at')} AS d, i.number, g.description, g.gross_mg, g.net_mg,
          g.fineness_bp / 100.0 AS purity, g.value,
          CASE WHEN i.cancelled_at IS NULL THEN 'Taken' ELSE 'Returned' END AS status
        FROM old_gold g JOIN invoices i ON i.id = g.invoice_id WHERE ${IST_DAY('g.created_at')} BETWEEN ? AND ?`,
        ['d', 'number', 'description', 'gross_mg', 'net_mg', 'purity', 'value', 'status'], from, to);
      return table([['Date'], ['Bill no'], ['Description'], ['Gross g', 'weight'], ['Net g', 'weight'], ['Purity %'],
        ['Value', 'money'], ['Status']], rows,
        [['Value taken', total(rows.filter((r) => r[7] === 'Taken'), 6), 'money']]);
    },
    stock: () => {
      const rows = rowsOf(`SELECT b.name AS branch, i.category, i.purity, COUNT(*) AS pieces, SUM(i.gross_mg) AS gross,
          SUM(i.net_mg) AS net, SUM(i.cost_paise) AS cost FROM items i JOIN branches b ON b.id = i.branch_id
        WHERE i.status = 'in_stock' GROUP BY b.id, i.category, i.purity ORDER BY b.id, i.category`,
        ['branch', 'category', 'purity', 'pieces', 'gross', 'net', 'cost']);
      return table([['Branch'], ['Category'], ['Purity'], ['Pieces'], ['Gross g', 'weight'], ['Net g', 'weight'],
        ['Cost', 'money']], rows, [['Pieces', total(rows, 3)], ['Net weight', total(rows, 5), 'weight'],
        ['Cost value', total(rows, 6), 'money']]);
    },
    dues: () => {
      const rows = rowsOf(`SELECT i.number, ${IST_DAY('i.created_at')} AS d, c.name, c.phone, i.total,
          i.total - COALESCE((SELECT SUM(amount) FROM invoice_payments p WHERE p.invoice_id = i.id), 0) AS due
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.cancelled_at IS NULL AND due > 0 ORDER BY i.id`,
        ['number', 'd', 'name', 'phone', 'total', 'due']);
      return table([['Bill no'], ['Date'], ['Customer'], ['Phone'], ['Bill total', 'money'], ['Due', 'money']], rows,
        [['Open bills', rows.length], ['Total due', total(rows, 5), 'money']]);
    },
    daybook: (from, to) => {
      const rows = rowsOf(`SELECT j.day, j.id, j.memo, l.account, l.debit, l.credit FROM journal j
        JOIN journal_lines l ON l.journal_id = j.id WHERE j.day BETWEEN ? AND ? ORDER BY j.id, l.id`,
        ['day', 'id', 'memo', 'account', 'debit', 'credit'], from, to)
        .map(([d, id, memo, account, debit, credit]) => [d, id, memo, ACCOUNTS[account][0], debit, credit]);
      return table([['Date'], ['Entry'], ['Details'], ['Account'], ['Debit', 'money'], ['Credit', 'money']], rows,
        [['Debits', total(rows, 4), 'money'], ['Credits', total(rows, 5), 'money']]);
    },
    trial: (from, to) => {
      const rows = accountTotals('0000-01-01', to).map(({ account, debit, credit }) => {
        const net = debit - credit;
        return [account, ACCOUNTS[account][0], net > 0 ? net : 0, net < 0 ? -net : 0];
      });
      return table([['Code'], ['Account'], ['Debit', 'money'], ['Credit', 'money']], rows,
        [['Debits', total(rows, 2), 'money'], ['Credits', total(rows, 3), 'money']]);
    },
    pnl: (from, to) => {
      const sums = accountTotals(from, to);
      const of = (type, sign) => sums.filter((s) => ACCOUNTS[s.account][1] === type)
        .map((s) => [type === 'income' ? 'Income' : 'Expense', ACCOUNTS[s.account][0], sign * (s.debit - s.credit)]);
      const income = of('income', -1);
      const expense = of('expense', 1);
      return table([['Type'], ['Account'], ['Amount', 'money']], [...income, ...expense],
        [['Income', total(income, 2), 'money'], ['Expenses', total(expense, 2), 'money'],
          ['Net profit', total(income, 2) - total(expense, 2), 'money']]);
    },
    balancesheet: (from, to) => {
      let profit = 0;
      const rows = [];
      for (const { account, debit, credit } of accountTotals('0000-01-01', to)) {
        const [name, type] = ACCOUNTS[account];
        if (type === 'income' || type === 'expense') profit += credit - debit;
        else rows.push([type === 'asset' ? 'Assets' : type === 'liability' ? 'Liabilities' : 'Equity', name,
          type === 'asset' ? debit - credit : credit - debit]);
      }
      rows.push(['Equity', 'Profit to date', profit]);
      rows.sort((a, b) => a[0].localeCompare(b[0]));
      const sum = (group) => total(rows.filter((r) => r[0] === group), 2);
      return table([['Group'], ['Account'], ['Amount', 'money']], rows,
        [['Assets', sum('Assets'), 'money'], ['Liabilities and equity', sum('Liabilities') + sum('Equity'), 'money']]);
    },
  };

  const build = (name, query) => {
    if (!Object.hasOwn(REPORTS, name)) throw new HttpError(404, 'Unknown report');
    const from = day(query.get('from'), 'From date');
    const to = day(query.get('to'), 'To date');
    if (from > to) throw bad('The from date is after the to date');
    return REPORTS[name](from, to);
  };
  route('GET', '/api/reports/([a-z]+)', 'admin', ({ params, query, res }) => {
    const report = build(params[0], query);
    if (query.get('format') !== 'csv') return report;
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${params[0]}.csv"`,
    });
    res.end(`﻿${toCsv(report.columns, report.rows)}`);
  });

  route('GET', '/api/dashboard', 'user', ({ user }) => {
    const now = today();
    const settings = shopSettings();
    const count = (sql, ...args) => one(sql, ...args).n;
    const trend = [];
    for (let back = 13; back >= 0; back -= 1) {
      const d = new Date(Date.parse(now) - back * 86400000).toISOString().slice(0, 10);
      trend.push({ day: d, total: count(`SELECT COALESCE(SUM(total), 0) AS n FROM invoices
        WHERE cancelled_at IS NULL AND ${IST_DAY('created_at')} = ?`, d) });
    }
    const upcoming = all(`SELECT name, phone, birthday, anniversary FROM customers
      WHERE birthday <> '' OR anniversary <> ''`).flatMap((c) =>
      [['Birthday', c.birthday], ['Anniversary', c.anniversary]].filter(([, date]) => date).map(([kind, date]) => {
        let next = `${now.slice(0, 4)}${date.slice(4)}`;
        if (next < now) next = `${Number(now.slice(0, 4)) + 1}${date.slice(4)}`;
        return { name: c.name, phone: c.phone, kind, in: daysBetween(now, next) };
      })).filter((e) => e.in <= 7).sort((a, b) => a.in - b.in);

    return {
      todaySales: trend.at(-1).total,
      todayBills: count(`SELECT COUNT(*) AS n FROM invoices WHERE cancelled_at IS NULL AND ${IST_DAY('created_at')} = ?`, now),
      stock: all(`SELECT CASE WHEN purity LIKE 'S%' THEN 'Silver' ELSE 'Gold' END AS metal, COUNT(*) AS pieces,
        SUM(net_mg) AS net FROM items WHERE status = 'in_stock' GROUP BY metal ORDER BY metal`),
      customerDues: user.role === 'admin' ? balance('1100') : null,
      trend, upcoming,
      orders: all(`SELECT t.number, c.name AS customer, t.description, t.due_date, t.status FROM orders t
        JOIN customers c ON c.id = t.customer_id WHERE t.status NOT IN ('delivered','cancelled') ORDER BY t.due_date LIMIT 6`),
      repairs: all(`SELECT t.number, c.name AS customer, t.article, t.due_date, t.status FROM repairs t
        JOIN customers c ON c.id = t.customer_id WHERE t.status NOT IN ('delivered','cancelled') ORDER BY t.due_date LIMIT 6`),
      lowStock: all(`SELECT category, SUM(status = 'in_stock') AS pieces FROM items GROUP BY category
        HAVING pieces < ? ORDER BY pieces`, settings.low_stock_level),
      overdueLoans: user.role === 'admin'
        ? count(`SELECT COUNT(*) AS n FROM loans WHERE status = 'open' AND due_date < ?`, now) : null,
      bookings: user.role === 'admin'
        ? count("SELECT COUNT(*) AS n FROM sf_appointments WHERE status = 'pending' AND substr(scheduled_at, 1, 10) >= ?", now) : null,
      schemesDue: count(`SELECT COUNT(*) AS n FROM schemes s WHERE s.status = 'active'
        AND (SELECT COUNT(*) FROM scheme_installments i WHERE i.scheme_id = s.id) < s.months
        AND NOT EXISTS (SELECT 1 FROM scheme_installments i WHERE i.scheme_id = s.id
          AND substr(${IST_DAY('i.created_at')}, 1, 7) = ?)`, now.slice(0, 7)),
    };
  });
}
