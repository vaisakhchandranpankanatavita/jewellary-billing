// Customers, quotes, tax invoices, payments and estimates.
import * as billing from '../billing.js';
import { HttpError, bad, conflict, text, optional, money, positiveMoney, weight, scaled, mode, MODES } from '../lib/input.js';
import { cashAccount, PAN_REQUIRED_ABOVE } from '../lib/context.js';
import { schemeValue } from './services.js';

export default function sales(ctx, route) {
  const { all, one, run, insert, must, unique, tx, stamp, today, nextNumber, post, reverse, rateMap, shopSettings } = ctx;

  // Prices come from stored stock and saved rates. Client prices are never trusted.
  function quote(body) {
    const ids = Array.isArray(body.itemIds) ? body.itemIds.map(Number) : [];
    if (!ids.length) throw bad('Add at least one item to the bill');
    if (new Set(ids).size !== ids.length) throw bad('The same item is on the bill twice');
    const rates = rateMap();
    const lines = ids.map((id) => {
      const item = one('SELECT * FROM items WHERE id = ?', id);
      if (!item) throw bad('An item on the bill no longer exists');
      if (item.status !== 'in_stock') throw conflict(`${item.tag} is not in stock`);
      const rate = rates[item.purity];
      if (!rate) throw conflict(`Save today's ${item.purity} rate first`);
      return { item, rate, ...billing.priceLine(item, rate) };
    });
    if (new Set(lines.map((l) => l.item.branch_id)).size > 1) throw bad('All items on a bill must be in the same branch');

    const oldGold = (Array.isArray(body.oldGold) ? body.oldGold : []).map((entry) => {
      const gross_mg = weight(entry.grossWeight, 'Old gold gross weight');
      const net_mg = weight(entry.netWeight, 'Old gold net weight');
      if (net_mg > gross_mg) throw bad('Old gold net weight cannot be more than gross weight');
      const fineness_bp = scaled(entry.purity, 100, 'Old gold purity %', { min: 100, max: 10000 });
      if (!rates['24K']) throw conflict("Save today's 24K rate to value old gold");
      return {
        description: text(entry.description, 'Old gold description'), gross_mg, net_mg, fineness_bp,
        rate_paise: rates['24K'], value: billing.oldGoldValue(net_mg, fineness_bp, rates['24K']),
      };
    });

    let sums;
    try {
      sums = billing.totals(lines.map((l) => l.amount), money(body.discount, 'Discount'), Boolean(body.interState));
    } catch (error) {
      if (error instanceof RangeError) throw bad(error.message);
      throw error;
    }
    const oldGoldTotal = oldGold.reduce((s, g) => s + g.value, 0);
    return { lines, oldGold, oldGoldTotal, ...sums };
  }

  const lineView = ({ item, rate, metal, wastage, making, stone, amount }) => ({
    id: item.id, tag: item.tag, name: item.name, purity: item.purity, huid: item.huid, gross_mg: item.gross_mg,
    net_mg: item.net_mg, rate_paise: rate, metal, wastage, making, stone, amount,
  });

  const paidOn = (id) => one('SELECT COALESCE(SUM(amount), 0) AS n FROM invoice_payments WHERE invoice_id = ?', id).n;

  function invoiceDetail(id) {
    const invoice = one(`SELECT i.*, u.username AS billed_by, b.name AS branch FROM invoices i
      JOIN users u ON u.id = i.created_by JOIN branches b ON b.id = i.branch_id WHERE i.id = ?`, Number(id));
    if (!invoice) throw new HttpError(404, 'Bill not found');
    const paid = paidOn(invoice.id);
    return {
      ...invoice,
      shop: JSON.parse(invoice.shop_snapshot),
      customer: JSON.parse(invoice.customer_snapshot),
      lines: all('SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY id', invoice.id),
      payments: all('SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY id', invoice.id),
      oldGold: all('SELECT * FROM old_gold WHERE invoice_id = ? ORDER BY id', invoice.id),
      paid, due: invoice.cancelled_at ? 0 : invoice.total - paid,
    };
  }

  // Record one settlement against a bill and book it.
  function settle(user, invoice, paymentMode, amount, note = '', debitLines = null) {
    insert('invoice_payments', { invoice_id: invoice.id, mode: paymentMode, amount, note, created_at: stamp() });
    post(user, {
      memo: `${paymentMode} against ${invoice.number}`, refType: 'payment', refId: invoice.id, invoiceId: invoice.id,
      lines: [...(debitLines ?? [[cashAccount(paymentMode), amount, 0]]), ['1100', 0, amount]],
    });
  }

  function readPayments(list) {
    return (Array.isArray(list) ? list : [])
      .filter((p) => Number(p.amount) > 0)
      .map((p) => ({ mode: mode(p.mode), amount: positiveMoney(p.amount, 'Payment'), note: optional(p.note, 'Reference', 60) }));
  }

  // Creates the invoice row, its lines and the revenue entry. Must run inside a transaction.
  function createInvoice(user, { kind, branchId, customer, sums, interState, taxPercent, lines }) {
    if (sums.total >= PAN_REQUIRED_ABOVE && !customer.pan) {
      throw bad('Add the customer PAN for bills of ₹2,00,000 or more');
    }
    const number = nextNumber(kind === 'sale' ? 'INV' : 'SRV', true);
    const id = insert('invoices', {
      number, kind, created_at: stamp(), created_by: user.id, branch_id: branchId, customer_id: customer.id,
      customer_snapshot: JSON.stringify(customer), shop_snapshot: JSON.stringify(shopSettings()),
      inter_state: interState ? 1 : 0, tax_percent: taxPercent, subtotal: sums.subtotal, discount: sums.discount,
      taxable: sums.taxable, cgst: sums.cgst, sgst: sums.sgst, igst: sums.igst, round_off: sums.roundOff,
      total: sums.total,
    });
    for (const line of lines) insert('invoice_lines', { invoice_id: id, ...line });
    post(user, {
      memo: `Bill ${number}`, refType: 'invoice', refId: id, invoiceId: id,
      lines: [
        ['1100', sums.total, 0], [kind === 'sale' ? '4000' : '4010', 0, sums.taxable],
        ['2100', 0, sums.cgst], ['2101', 0, sums.sgst], ['2102', 0, sums.igst], ['5900', 0, sums.roundOff],
      ],
    });
    return { id, number };
  }

  // Money received now, with the daily cash check.
  function receive(user, invoice, customerId, payments) {
    const cash = payments.filter((p) => p.mode === 'Cash').reduce((s, p) => s + p.amount, 0);
    if (cash) ctx.checkCash(customerId, cash);
    for (const p of payments) settle(user, invoice, p.mode, p.amount, p.note);
  }
  ctx.sales = { createInvoice, readPayments, receive, invoiceDetail };

  route('POST', '/api/quote', 'user', ({ body }) => {
    const result = quote(body);
    return { ...result, lines: result.lines.map(lineView) };
  });

  route('POST', '/api/invoices', 'user', ({ body, user }) => {
    const id = tx(() => {
      const q = quote(body);
      // Reject if the rate changed after the customer was shown the total.
      if (q.total !== body.expectedTotal) throw conflict('Prices changed. Review the new total and save again.');
      const customer = ctx.findOrCreateCustomer(body.customer ?? {});
      const invoice = createInvoice(user, {
        kind: 'sale', branchId: q.lines[0].item.branch_id, customer, sums: q,
        interState: Boolean(body.interState), taxPercent: billing.GST_PERCENT,
        lines: q.lines.map(({ item, rate, metal, wastage, making, stone, amount }) => ({
          item_id: item.id, tag: item.tag, name: item.name, hsn: billing.HSN, purity: item.purity, huid: item.huid,
          gross_mg: item.gross_mg, net_mg: item.net_mg, rate_paise: rate, metal, wastage, making, stone, amount,
        })),
      });
      let cost = 0;
      for (const { item } of q.lines) {
        run(`UPDATE items SET status = 'sold' WHERE id = ?`, item.id);
        cost += item.cost_paise;
      }
      post(user, {
        memo: `Cost of goods ${invoice.number}`, refType: 'invoice', refId: invoice.id, invoiceId: invoice.id,
        lines: [['5000', cost, 0], ['1200', 0, cost]],
      });

      let remaining = q.total;
      // Old gold pays part of the bill. GST stays on the full sale value.
      if (q.oldGoldTotal > remaining) throw bad('Old gold value is more than the bill total');
      if (q.oldGoldTotal) {
        for (const g of q.oldGold) insert('old_gold', { invoice_id: invoice.id, ...g, created_at: stamp() });
        settle(user, invoice, 'Old gold', q.oldGoldTotal, '', [['1210', q.oldGoldTotal, 0]]);
        remaining -= q.oldGoldTotal;
      }
      if (body.orderId) {
        const order = must('orders', body.orderId, 'Order');
        if (order.customer_id !== customer.id) throw bad('That order belongs to another customer');
        if (order.status === 'delivered' || order.status === 'cancelled') throw conflict(`Order ${order.number} is closed`);
        const advance = one('SELECT COALESCE(SUM(amount), 0) AS n FROM order_advances WHERE order_id = ?', order.id).n;
        if (advance > remaining) throw bad('The order advance is more than the amount left on this bill');
        if (advance) settle(user, invoice, 'Order advance', advance, order.number, [['2200', advance, 0]]);
        run(`UPDATE orders SET status = 'delivered', invoice_id = ? WHERE id = ?`, invoice.id, order.id);
        remaining -= advance;
      }
      if (body.schemeId) {
        const scheme = must('schemes', body.schemeId, 'Scheme');
        if (scheme.customer_id !== customer.id) throw bad('That scheme belongs to another customer');
        if (scheme.status !== 'active') throw conflict(`Scheme ${scheme.number} is closed`);
        const { paid, bonus, value } = schemeValue(ctx, scheme);
        if (!value) throw bad('Nothing has been paid into that scheme');
        if (value > remaining) throw bad('The bill must be at least the scheme value to redeem it');
        settle(user, invoice, 'Savings scheme', value, scheme.number, [['2300', paid, 0], ['5400', bonus, 0]]);
        run(`UPDATE schemes SET status = 'redeemed', invoice_id = ? WHERE id = ?`, invoice.id, scheme.id);
        remaining -= value;
      }
      const payments = ctx.sales.readPayments(body.payments);
      const paying = payments.reduce((s, p) => s + p.amount, 0);
      if (paying > remaining) throw bad('Payments are more than the amount left on this bill');
      if (paying < remaining && !customer.phone) throw bad('Add a phone number to give this customer credit');
      receive(user, { id: invoice.id, number: invoice.number }, customer.id, payments);
      return invoice.id;
    });
    return invoiceDetail(id);
  });

  route('GET', '/api/invoices', 'user', () => ({
    invoices: all(`SELECT i.id, i.number, i.kind, i.created_at, i.total, i.cancelled_at, c.name AS customer,
        COALESCE((SELECT SUM(amount) FROM invoice_payments p WHERE p.invoice_id = i.id), 0) AS paid
      FROM invoices i JOIN customers c ON c.id = i.customer_id ORDER BY i.id DESC LIMIT 500`),
  }));
  route('GET', '/api/invoices/:id', 'user', ({ params }) => invoiceDetail(params[0]));

  route('POST', '/api/invoices/:id/payments', 'user', ({ body, params, user }) => {
    tx(() => {
      const invoice = invoiceDetail(params[0]);
      const payments = readPayments([body]);
      if (!payments.length) throw bad('Enter an amount');
      if (payments[0].amount > invoice.due) throw bad('That is more than the amount due');
      receive(user, invoice, invoice.customer_id, payments);
    });
    return invoiceDetail(params[0]);
  });

  // A cancelled bill stays on record. Every entry it created is reversed, and money taken is shown as refunded.
  route('POST', '/api/invoices/:id/cancel', 'admin', ({ body, params, user }) => {
    const reason = text(body.reason, 'Reason');
    tx(() => {
      const invoice = invoiceDetail(params[0]);
      if (invoice.cancelled_at) throw conflict('This bill is already cancelled');
      run('UPDATE invoices SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?',
        stamp(), user.id, reason, invoice.id);
      run(`UPDATE items SET status = 'in_stock' WHERE id IN
           (SELECT item_id FROM invoice_lines WHERE invoice_id = ? AND item_id IS NOT NULL)`, invoice.id);
      for (const entry of all('SELECT * FROM journal WHERE invoice_id = ? AND reverses IS NULL', invoice.id)) {
        reverse(user, entry, `Cancelled ${invoice.number}: ${entry.memo}`);
      }
      run(`UPDATE orders SET status = 'ready', invoice_id = NULL WHERE invoice_id = ?`, invoice.id);
      run(`UPDATE schemes SET status = 'active', invoice_id = NULL WHERE invoice_id = ?`, invoice.id);
      run(`UPDATE repairs SET status = 'ready', invoice_id = NULL WHERE invoice_id = ?`, invoice.id);
    });
    return invoiceDetail(params[0]);
  });

  // Estimates are price quotations only: no money is taken and no stock moves.
  route('GET', '/api/estimates', 'user', () => ({
    rows: all('SELECT id, number, created_at, customer_name, data FROM estimates ORDER BY id DESC LIMIT 200')
      .map(({ data, ...row }) => ({ ...row, total: JSON.parse(data).total })),
  }));
  route('GET', '/api/estimates/:id', 'user', ({ params }) => {
    const row = must('estimates', params[0], 'Estimate');
    return { ...row, data: JSON.parse(row.data), shop: shopSettings() };
  });
  route('POST', '/api/estimates', 'user', ({ body, user }) => {
    const customer_name = text(body.customer?.name, 'Customer name');
    return tx(() => {
      const q = quote({ ...body, oldGold: [] });
      const number = nextNumber('EST');
      const data = JSON.stringify({ ...q, lines: q.lines.map(lineView), valid_on: today() });
      return { id: insert('estimates', { number, created_at: stamp(), created_by: user.id, customer_name, data }) };
    });
  });

  route('GET', '/api/customers', 'user', () => ({
    customers: all(`SELECT c.*,
        COALESCE((SELECT SUM(total) FROM invoices i WHERE i.customer_id = c.id AND cancelled_at IS NULL), 0) AS bought,
        COALESCE((SELECT SUM(total) FROM invoices i WHERE i.customer_id = c.id AND cancelled_at IS NULL), 0)
        - COALESCE((SELECT SUM(p.amount) FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
                    WHERE i.customer_id = c.id AND i.cancelled_at IS NULL), 0) AS due
      FROM customers c ORDER BY c.name COLLATE NOCASE`),
  }));
  route('GET', '/api/customers/:id', 'user', ({ params }) => {
    const customer = must('customers', params[0], 'Customer');
    const rows = (sql) => all(sql, customer.id);
    return {
      customer,
      invoices: rows('SELECT id, number, created_at, total, cancelled_at FROM invoices WHERE customer_id = ? ORDER BY id DESC'),
      orders: rows('SELECT number, description, status, due_date FROM orders WHERE customer_id = ? ORDER BY id DESC'),
      repairs: rows('SELECT number, article, status, due_date FROM repairs WHERE customer_id = ? ORDER BY id DESC'),
      schemes: rows('SELECT number, monthly, months, status FROM schemes WHERE customer_id = ? ORDER BY id DESC'),
      loans: rows('SELECT number, principal, outstanding, status FROM loans WHERE customer_id = ? ORDER BY id DESC'),
    };
  });
  route('POST', '/api/customers', 'user', ({ body }) => {
    const row = { ...ctx.readCustomer(body), created_at: stamp() };
    return { id: unique(() => insert('customers', row), 'Another customer has this phone number') };
  });
  route('POST', '/api/customers/:id', 'user', ({ body, params }) => {
    const customer = must('customers', params[0], 'Customer');
    const row = ctx.readCustomer(body);
    unique(() => run(`UPDATE customers SET ${Object.keys(row).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      ...Object.values(row), customer.id), 'Another customer has this phone number');
    return { id: customer.id };
  });

  route('GET', '/api/payment-modes', 'user', () => ({ modes: MODES }));
}
