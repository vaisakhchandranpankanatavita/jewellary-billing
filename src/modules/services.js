// Customer orders, repairs, karigar job work, savings schemes and gold loans.
import * as billing from '../billing.js';
import { bad, conflict, text, optional, oneOf, money, positiveMoney, weight, scaled, day, mode } from '../lib/input.js';
import { cashAccount } from '../lib/context.js';

export const MAX_LOAN_TO_VALUE = 75; // percent
export const MAX_SCHEME_MONTHS = 11;

// What a savings scheme is worth against a bill. The bonus applies only once every instalment is paid.
export function schemeValue(ctx, scheme) {
  const { paid, count } = ctx.one(
    'SELECT COALESCE(SUM(amount), 0) AS paid, COUNT(*) AS count FROM scheme_installments WHERE scheme_id = ?', scheme.id);
  const bonus = count >= scheme.months ? scheme.bonus : 0;
  return { paid, count, bonus, value: paid + bonus };
}

export default function services(ctx, route) {
  const { all, one, run, insert, must, unique, tx, stamp, today, nextNumber, post, shopSettings } = ctx;
  const join = (table, extra = '') => `SELECT t.*, c.name AS customer, c.phone ${extra}
    FROM ${table} t JOIN customers c ON c.id = t.customer_id`;
  const open = (row, label, closed) => {
    if (closed.includes(row.status)) throw conflict(`${label} ${row.number} is ${row.status}`);
    return row;
  };

  // ---- customer orders ---------------------------------------------------
  const advanceOf = '(SELECT COALESCE(SUM(amount), 0) FROM order_advances a WHERE a.order_id = t.id) AS advance';
  route('GET', '/api/orders', 'user', () => ({
    rows: all(`${join('orders', `, k.name AS karigar, ${advanceOf}`).replace(
      'ON c.id = t.customer_id', 'ON c.id = t.customer_id LEFT JOIN karigars k ON k.id = t.karigar_id')}
      ORDER BY t.status IN ('delivered','cancelled'), t.due_date`),
  }));
  function takeAdvance(user, order, amount, paymentMode) {
    if (paymentMode === 'Cash') ctx.checkCash(order.customer_id, amount);
    insert('order_advances', { order_id: order.id, amount, mode: paymentMode, created_at: stamp() });
    post(user, {
      memo: `Advance for ${order.number}`, refType: 'order', refId: order.id,
      lines: [[cashAccount(paymentMode), amount, 0], ['2200', 0, amount]],
    });
  }
  route('POST', '/api/orders', 'user', ({ body, user }) => tx(() => {
    const customer = ctx.findOrCreateCustomer(body);
    const id = insert('orders', {
      number: nextNumber('ORD'), customer_id: customer.id,
      description: text(body.description, 'Design details', { max: 500 }),
      purity: oneOf(body.purity, Object.keys(billing.PURITIES), 'Purity'),
      weight_mg: scaled(body.weight || 0, 1000, 'Approximate weight'),
      estimate: money(body.estimate, 'Estimated price'),
      due_date: day(body.dueDate, 'Delivery date'),
      karigar_id: body.karigarId ? must('karigars', body.karigarId, 'Karigar').id : null,
      created_at: stamp(),
    });
    const amount = money(body.advance, 'Advance');
    if (amount) takeAdvance(user, must('orders', id, 'Order'), amount, mode(body.mode));
    return { id };
  }));
  route('POST', '/api/orders/:id/advance', 'user', ({ body, params, user }) => tx(() => {
    const order = open(must('orders', params[0], 'Order'), 'Order', ['delivered', 'cancelled']);
    takeAdvance(user, order, positiveMoney(body.amount, 'Advance'), mode(body.mode));
    return { ok: true };
  }));
  route('POST', '/api/orders/:id/status', 'user', ({ body, params }) => {
    const order = open(must('orders', params[0], 'Order'), 'Order', ['delivered', 'cancelled']);
    const status = oneOf(body.status, ['new', 'in_progress', 'ready'], 'Status');
    const karigar = body.karigarId ? must('karigars', body.karigarId, 'Karigar').id : order.karigar_id;
    run('UPDATE orders SET status = ?, karigar_id = ? WHERE id = ?', status, karigar, order.id);
    return { ok: true };
  });
  route('POST', '/api/orders/:id/cancel', 'admin', ({ body, params, user }) => tx(() => {
    const order = open(must('orders', params[0], 'Order'), 'Order', ['delivered', 'cancelled']);
    const advance = one('SELECT COALESCE(SUM(amount), 0) AS n FROM order_advances WHERE order_id = ?', order.id).n;
    if (advance) {
      const refundMode = mode(body.mode);
      post(user, {
        memo: `Advance refunded for ${order.number}`, refType: 'order', refId: order.id,
        lines: [['2200', advance, 0], [cashAccount(refundMode), 0, advance]],
      });
    }
    run(`UPDATE orders SET status = 'cancelled' WHERE id = ?`, order.id);
    return { refunded: advance };
  }));

  // ---- repairs -------------------------------------------------------------
  route('GET', '/api/repairs', 'user', () => ({
    rows: all(`${join('repairs')} ORDER BY t.status IN ('delivered','cancelled'), t.due_date`),
  }));
  route('POST', '/api/repairs', 'user', ({ body }) => tx(() => {
    const customer = ctx.findOrCreateCustomer(body);
    return {
      id: insert('repairs', {
        number: nextNumber('REP'), customer_id: customer.id, article: text(body.article, 'Article'),
        weight_mg: weight(body.weight, 'Weight received'), work: text(body.work, 'Work needed', { max: 500 }),
        charge: money(body.charge, 'Estimated charge'), due_date: day(body.dueDate, 'Promised date'),
        created_at: stamp(),
      }),
    };
  }));
  route('POST', '/api/repairs/:id/status', 'user', ({ body, params }) => {
    const repair = open(must('repairs', params[0], 'Repair'), 'Repair', ['delivered', 'cancelled']);
    run('UPDATE repairs SET status = ? WHERE id = ?',
      oneOf(body.status, ['received', 'in_progress', 'ready', 'cancelled'], 'Status'), repair.id);
    return { ok: true };
  });
  // Handing over a paid repair raises a service invoice. A free repair closes without one.
  route('POST', '/api/repairs/:id/deliver', 'user', ({ body, params, user }) => tx(() => {
    const repair = open(must('repairs', params[0], 'Repair'), 'Repair', ['delivered', 'cancelled']);
    const charge = money(body.charge, 'Charge');
    let invoiceId = null;
    if (charge) {
      const customer = must('customers', repair.customer_id, 'Customer');
      const taxPercent = shopSettings().repair_gst_percent;
      const sums = billing.totals([charge], 0, false, taxPercent);
      const invoice = ctx.sales.createInvoice(user, {
        kind: 'service', branchId: 1, customer, sums, interState: false, taxPercent,
        lines: [{ name: `Repair: ${repair.article} (${repair.number})`, hsn: billing.REPAIR_SAC, amount: charge }],
      });
      ctx.sales.receive(user, invoice, customer.id,
        ctx.sales.readPayments([{ mode: body.mode, amount: sums.total / 100 }]));
      invoiceId = invoice.id;
    }
    run(`UPDATE repairs SET status = 'delivered', charge = ?, invoice_id = ? WHERE id = ?`, charge, invoiceId, repair.id);
    return { invoiceId };
  }));

  // ---- karigar job work ----------------------------------------------------
  // Metal balance is kept in fine (pure) weight so different purities add up correctly.
  const KARIGAR_BALANCE = `SELECT k.id, k.name, k.phone,
      CAST(ROUND(COALESCE(SUM(CASE e.type WHEN 'issue' THEN e.weight_mg * e.fineness_bp / 10000.0
        WHEN 'receive' THEN -(e.weight_mg + e.wastage_mg) * e.fineness_bp / 10000.0 ELSE 0 END), 0)) AS INTEGER) AS fine_mg,
      COALESCE(SUM(CASE e.type WHEN 'receive' THEN e.amount WHEN 'payment' THEN -e.amount ELSE 0 END), 0) AS labour_due
    FROM karigars k LEFT JOIN karigar_entries e ON e.karigar_id = k.id`;
  route('GET', '/api/karigars', 'user', () => ({ rows: all(`${KARIGAR_BALANCE} GROUP BY k.id ORDER BY k.name`) }));
  route('GET', '/api/karigars/:id', 'admin', ({ params }) => ({
    karigar: one(`${KARIGAR_BALANCE} WHERE k.id = ? GROUP BY k.id`, must('karigars', params[0], 'Karigar').id),
    entries: all('SELECT * FROM karigar_entries WHERE karigar_id = ? ORDER BY id DESC', Number(params[0])),
  }));
  route('POST', '/api/karigars', 'admin', ({ body }) => {
    const row = { name: text(body.name, 'Name'), phone: optional(body.phone, 'Phone', 15) };
    return { id: unique(() => insert('karigars', row), 'That karigar already exists') };
  });
  route('POST', '/api/karigars/:id/entries', 'admin', ({ body, params, user }) => tx(() => {
    const karigar = must('karigars', params[0], 'Karigar');
    const type = oneOf(body.type, ['issue', 'receive', 'payment'], 'Entry type');
    const row = { karigar_id: karigar.id, type, note: optional(body.note, 'Note'), created_at: stamp() };
    if (type === 'payment') {
      row.amount = positiveMoney(body.amount, 'Amount');
    } else {
      row.weight_mg = weight(body.weight, 'Weight');
      row.fineness_bp = scaled(body.purity, 100, 'Purity %', { min: 100, max: 10000 });
      if (type === 'receive') {
        row.wastage_mg = scaled(body.wastage || 0, 1000, 'Wastage');
        row.amount = money(body.amount, 'Labour charge');
      }
    }
    const id = insert('karigar_entries', row);
    if (type === 'receive' && row.amount) {
      post(user, { memo: `Labour: ${karigar.name}`, refType: 'karigar', refId: id,
        lines: [['5200', row.amount, 0], ['2400', 0, row.amount]] });
    }
    if (type === 'payment') {
      const paymentMode = mode(body.mode);
      post(user, { memo: `Paid karigar ${karigar.name}`, refType: 'karigar', refId: id,
        lines: [['2400', row.amount, 0], [cashAccount(paymentMode), 0, row.amount]] });
    }
    return { id };
  }));

  // ---- savings schemes -----------------------------------------------------
  route('GET', '/api/schemes', 'user', () => ({
    rows: all(`${join('schemes')} ORDER BY t.status <> 'active', t.id DESC`)
      .map((s) => ({ ...s, ...schemeValue(ctx, s) })),
  }));
  function collect(user, scheme, paymentMode) {
    const { count } = schemeValue(ctx, scheme);
    if (count >= scheme.months) throw conflict('All instalments are already paid');
    if (paymentMode === 'Cash') ctx.checkCash(scheme.customer_id, scheme.monthly);
    insert('scheme_installments', { scheme_id: scheme.id, amount: scheme.monthly, mode: paymentMode, created_at: stamp() });
    post(user, { memo: `Instalment ${count + 1} for ${scheme.number}`, refType: 'scheme', refId: scheme.id,
      lines: [[cashAccount(paymentMode), scheme.monthly, 0], ['2300', 0, scheme.monthly]] });
  }
  route('POST', '/api/schemes', 'user', ({ body, user }) => tx(() => {
    const customer = ctx.findOrCreateCustomer(body);
    if (!customer.phone) throw bad('A scheme member needs a phone number');
    const monthly = positiveMoney(body.monthly, 'Monthly instalment');
    const id = insert('schemes', {
      number: nextNumber('SCH'), customer_id: customer.id, monthly,
      months: scaled(body.months, 1, `Months (up to ${MAX_SCHEME_MONTHS})`, { min: 1, max: MAX_SCHEME_MONTHS }),
      bonus: money(body.bonus, 'Bonus', { max: monthly }), start_date: today(), created_at: stamp(),
    });
    collect(user, must('schemes', id, 'Scheme'), mode(body.mode));
    return { id };
  }));
  route('POST', '/api/schemes/:id/collect', 'user', ({ body, params, user }) => tx(() => {
    collect(user, open(must('schemes', params[0], 'Scheme'), 'Scheme', ['redeemed', 'closed']), mode(body.mode));
    return { ok: true };
  }));
  route('POST', '/api/schemes/:id/close', 'admin', ({ body, params, user }) => tx(() => {
    const scheme = open(must('schemes', params[0], 'Scheme'), 'Scheme', ['redeemed', 'closed']);
    const { paid } = schemeValue(ctx, scheme);
    const refundMode = mode(body.mode);
    post(user, { memo: `Scheme ${scheme.number} closed and refunded`, refType: 'scheme', refId: scheme.id,
      lines: [['2300', paid, 0], [cashAccount(refundMode), 0, paid]] });
    run(`UPDATE schemes SET status = 'closed' WHERE id = ?`, scheme.id);
    return { refunded: paid };
  }));

  // ---- gold loans ------------------------------------------------------------
  const interestNow = (loan) => (loan.status !== 'open' ? 0
    : loan.interest_due + billing.interestFor(loan.outstanding, loan.rate_bp, billing.daysBetween(loan.interest_from, today())));
  route('GET', '/api/loans', 'admin', () => ({
    rows: all(`${join('loans')} ORDER BY t.status <> 'open', t.due_date`)
      .map((l) => ({ ...l, interest_now: interestNow(l) })),
  }));
  route('GET', '/api/loans/:id', 'admin', ({ params }) => {
    const loan = must('loans', params[0], 'Loan');
    return {
      ...loan, interest_now: interestNow(loan), customer: must('customers', loan.customer_id, 'Customer'),
      payments: all('SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY id', loan.id), shop: shopSettings(),
    };
  });
  route('POST', '/api/loans', 'admin', ({ body, user }) => tx(() => {
    const customer = ctx.findOrCreateCustomer(body);
    if (!customer.phone || !customer.address) throw bad('A loan needs the customer phone number and address');
    const purity = oneOf(body.purity, Object.keys(billing.PURITIES), 'Purity');
    const rate = ctx.rateMap()[purity];
    if (!rate) throw conflict(`Save today's ${purity} rate first`);
    const gross_mg = weight(body.grossWeight, 'Gross weight');
    const net_mg = weight(body.netWeight, 'Net weight');
    if (net_mg > gross_mg) throw bad('Net weight cannot be more than gross weight');
    const value = Math.round((net_mg * rate) / 1000);
    const principal = positiveMoney(body.principal, 'Loan amount');
    const limit = Math.floor((value * MAX_LOAN_TO_VALUE) / 100);
    if (principal > limit) throw bad(`Loan cannot be more than ${MAX_LOAN_TO_VALUE}% of value: ₹${Math.floor(limit / 100)}`);
    const dueDate = day(body.dueDate, 'Due date');
    if (dueDate <= today()) throw bad('Due date must be after today');
    const paymentMode = mode(body.mode);
    const number = nextNumber('GL');
    const id = insert('loans', {
      number, customer_id: customer.id, pledge: text(body.pledge, 'Pledged articles', { max: 500 }),
      gross_mg, net_mg, purity, value, principal, outstanding: principal,
      rate_bp: scaled(body.interest, 100, 'Interest % per month', { max: 500 }),
      interest_from: today(), start_date: today(), due_date: dueDate, created_at: stamp(),
    });
    post(user, { memo: `Gold loan ${number}`, refType: 'loan', refId: id,
      lines: [['1220', principal, 0], [cashAccount(paymentMode), 0, principal]] });
    return { id };
  }));
  // Payments clear interest first, then principal. The loan closes when both reach zero.
  route('POST', '/api/loans/:id/pay', 'admin', ({ body, params, user }) => tx(() => {
    const loan = open(must('loans', params[0], 'Loan'), 'Loan', ['closed']);
    const interest = interestNow(loan);
    const amount = money(body.amount, 'Amount');
    if (amount > interest + loan.outstanding) throw bad('That is more than the total due');
    if (!amount && interest + loan.outstanding > 0) throw bad('Enter an amount');
    const interestPaid = Math.min(amount, interest);
    const principalPaid = amount - interestPaid;
    const outstanding = loan.outstanding - principalPaid;
    const interestLeft = interest - interestPaid;
    const closed = outstanding === 0 && interestLeft === 0;
    if (amount) {
      const paymentMode = mode(body.mode);
      if (paymentMode === 'Cash') ctx.checkCash(loan.customer_id, amount);
      insert('loan_payments', { loan_id: loan.id, interest: interestPaid, principal: principalPaid,
        mode: paymentMode, created_at: stamp() });
      post(user, { memo: `Payment on ${loan.number}`, refType: 'loan', refId: loan.id,
        lines: [[cashAccount(paymentMode), amount, 0], ['4020', 0, interestPaid], ['1220', 0, principalPaid]] });
    }
    run(`UPDATE loans SET outstanding = ?, interest_due = ?, interest_from = ?, status = ?, closed_at = ? WHERE id = ?`,
      outstanding, interestLeft, today(), closed ? 'closed' : 'open', closed ? stamp() : null, loan.id);
    return { closed, interestPaid, principalPaid };
  }));
  route('POST', '/api/loans/:id/renew', 'admin', ({ body, params }) => {
    const loan = open(must('loans', params[0], 'Loan'), 'Loan', ['closed']);
    const dueDate = day(body.dueDate, 'New due date');
    if (dueDate <= today()) throw bad('Due date must be after today');
    run('UPDATE loans SET due_date = ? WHERE id = ?', dueDate, loan.id);
    return { ok: true };
  });
}
