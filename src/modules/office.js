// Suppliers, purchases, cash and bank vouchers, staff, attendance and payroll.
import { bad, conflict, text, optional, oneOf, money, positiveMoney, scaled, day, mode } from '../lib/input.js';
import { cashAccount, ACCOUNTS } from '../lib/context.js';

export default function office(ctx, route) {
  const { all, one, insert, must, unique, tx, stamp, today, post, reverse, balance } = ctx;

  // ---- suppliers and purchases --------------------------------------------
  route('GET', '/api/suppliers', 'admin', () => ({ rows: all('SELECT * FROM suppliers ORDER BY name') }));
  route('POST', '/api/suppliers', 'admin', ({ body }) => {
    const row = {
      name: text(body.name, 'Supplier name'), phone: optional(body.phone, 'Phone', 15),
      gstin: optional(body.gstin, 'GSTIN', 15).toUpperCase(), address: optional(body.address, 'Address', 300),
    };
    return { id: unique(() => insert('suppliers', row), 'That supplier already exists') };
  });
  const PURCHASES = `SELECT p.*, s.name AS supplier,
      COALESCE((SELECT SUM(amount) FROM supplier_payments x WHERE x.purchase_id = p.id), 0) AS paid,
      COALESCE((SELECT SUM(cost_paise) FROM items i WHERE i.purchase_id = p.id), 0) AS tagged
    FROM purchases p JOIN suppliers s ON s.id = p.supplier_id`;
  route('GET', '/api/purchases', 'admin', () => ({ rows: all(`${PURCHASES} ORDER BY p.id DESC`) }));
  function paySupplier(user, purchaseId, amount, paymentMode, memo) {
    insert('supplier_payments', { purchase_id: purchaseId, amount, mode: paymentMode, created_at: stamp() });
    post(user, { memo, refType: 'purchase', refId: purchaseId,
      lines: [['2000', amount, 0], [cashAccount(paymentMode), 0, amount]] });
  }
  route('POST', '/api/purchases', 'admin', ({ body, user }) => tx(() => {
    const supplier = must('suppliers', body.supplierId, 'Supplier');
    const taxable = positiveMoney(body.taxable, 'Value before GST');
    const gst = money(body.gst, 'GST amount');
    const bill_no = text(body.billNo, 'Supplier bill number', { max: 40 });
    const id = unique(() => insert('purchases', {
      supplier_id: supplier.id, bill_no, bill_date: day(body.billDate, 'Bill date'), taxable, gst,
      total: taxable + gst, note: optional(body.note, 'Note'), created_at: stamp(),
    }), 'This supplier bill number is already entered');
    post(user, { memo: `Purchase ${bill_no} from ${supplier.name}`, refType: 'purchase', refId: id,
      lines: [['1200', taxable, 0], ['1300', gst, 0], ['2000', 0, taxable + gst]] });
    const paid = money(body.paid, 'Paid now', { max: taxable + gst });
    if (paid) paySupplier(user, id, paid, mode(body.mode), `Paid ${supplier.name} for ${bill_no}`);
    return { id };
  }));
  route('POST', '/api/purchases/:id/pay', 'admin', ({ body, params, user }) => tx(() => {
    const purchase = one(`${PURCHASES} WHERE p.id = ?`, Number(params[0]));
    if (!purchase) throw bad('Purchase not found');
    const amount = positiveMoney(body.amount, 'Amount');
    if (amount > purchase.total - purchase.paid) throw bad('That is more than the amount due');
    paySupplier(user, purchase.id, amount, mode(body.mode), `Paid ${purchase.supplier} for ${purchase.bill_no}`);
    return { ok: true };
  }));

  // ---- vouchers --------------------------------------------------------------
  const EXPENSE_ACCOUNTS = ['5500', '5510', '5520', '5590'];
  const KINDS = ['expense', 'income', 'capital', 'drawing', 'deposit', 'withdrawal'];
  route('GET', '/api/vouchers', 'admin', () => ({
    balances: { cash: balance('1000'), bank: balance('1010') },
    expenseAccounts: EXPENSE_ACCOUNTS.map((code) => ({ code, name: ACCOUNTS[code][0] })),
    rows: all(`SELECT j.id, j.day, j.memo, j.reverses, SUM(l.debit) AS amount,
        EXISTS(SELECT 1 FROM journal r WHERE r.reverses = j.id) AS reversed
      FROM journal j JOIN journal_lines l ON l.journal_id = j.id
      WHERE j.ref_type = 'voucher' GROUP BY j.id ORDER BY j.id DESC LIMIT 200`),
  }));
  route('POST', '/api/vouchers', 'admin', ({ body, user }) => tx(() => {
    const kind = oneOf(body.kind, KINDS, 'Voucher type');
    const amount = positiveMoney(body.amount, 'Amount');
    const memo = text(body.memo, 'Description');
    const money_ = kind === 'deposit' || kind === 'withdrawal' ? null : cashAccount(mode(body.mode));
    const pairs = {
      expense: () => [oneOf(body.account, EXPENSE_ACCOUNTS, 'Expense head'), money_],
      income: () => [money_, '4090'],
      capital: () => [money_, '3000'],
      drawing: () => ['3000', money_],
      deposit: () => ['1010', '1000'],
      withdrawal: () => ['1000', '1010'],
    };
    const [debit, credit] = pairs[kind]();
    post(user, { memo, refType: 'voucher', lines: [[debit, amount, 0], [credit, 0, amount]] });
    return { ok: true };
  }));
  // A wrong voucher is corrected with a reversing entry; both stay in the books.
  route('POST', '/api/vouchers/:id/reverse', 'admin', ({ params, user }) => tx(() => {
    const entry = must('journal', params[0], 'Voucher');
    if (entry.ref_type !== 'voucher' || entry.reverses) throw bad('Only an original voucher can be reversed');
    if (one('SELECT id FROM journal WHERE reverses = ?', entry.id)) throw conflict('Already reversed');
    reverse(user, entry, `Reversal: ${entry.memo}`);
    return { ok: true };
  }));

  // ---- staff and payroll -------------------------------------------------------
  const advanceBalance = (id) => one(`SELECT
      COALESCE((SELECT SUM(amount) FROM staff_advances WHERE employee_id = ?), 0)
    - COALESCE((SELECT SUM(recovery) FROM payslips WHERE employee_id = ?), 0) AS n`, id, id).n;
  route('GET', '/api/employees', 'admin', ({ query }) => {
    const on = day(query.get('day') || today(), 'Date');
    return {
      day: on,
      rows: all(`SELECT e.*, u.username, a.status AS attendance FROM employees e
          LEFT JOIN users u ON u.id = e.user_id LEFT JOIN attendance a ON a.employee_id = e.id AND a.day = ?
          ORDER BY e.name`, on).map((e) => ({ ...e, advance: advanceBalance(e.id) })),
      payslips: all(`SELECT p.*, e.name, e.job FROM payslips p JOIN employees e ON e.id = p.employee_id
                     ORDER BY p.id DESC LIMIT 100`),
    };
  });
  route('POST', '/api/employees', 'admin', ({ body }) => {
    const row = {
      name: text(body.name, 'Name'), phone: optional(body.phone, 'Phone', 15), job: optional(body.job, 'Job title', 60),
      salary: positiveMoney(body.salary, 'Monthly salary'),
      commission_bp: scaled(body.commission || 0, 100, 'Commission %', { max: 2000 }),
      user_id: body.userId ? must('users', body.userId, 'Login').id : null,
    };
    return { id: unique(() => insert('employees', row), 'That login is linked to another employee') };
  });
  route('POST', '/api/employees/:id/attendance', 'admin', ({ body, params }) => {
    const employee = must('employees', params[0], 'Employee');
    const on = day(body.day, 'Date');
    if (on > today()) throw bad('Attendance cannot be marked for a future date');
    ctx.run(`INSERT INTO attendance (employee_id, day, status) VALUES (?,?,?)
      ON CONFLICT(employee_id, day) DO UPDATE SET status = excluded.status`,
      employee.id, on, oneOf(body.status, ['present', 'half', 'leave', 'absent'], 'Attendance'));
    return { ok: true };
  });
  route('POST', '/api/employees/:id/advance', 'admin', ({ body, params, user }) => tx(() => {
    const employee = must('employees', params[0], 'Employee');
    const amount = positiveMoney(body.amount, 'Amount');
    const paymentMode = mode(body.mode);
    const id = insert('staff_advances', { employee_id: employee.id, amount, mode: paymentMode, created_at: stamp() });
    post(user, { memo: `Salary advance: ${employee.name}`, refType: 'staff', refId: id,
      lines: [['1230', amount, 0], [cashAccount(paymentMode), 0, amount]] });
    return { ok: true };
  }));

  // Absent days cost 1/30 of salary and half days 1/60. Paid leave costs nothing.
  function payFor(employee, month) {
    const counts = Object.fromEntries(all(
      `SELECT status, COUNT(*) AS n FROM attendance WHERE employee_id = ? AND substr(day, 1, 7) = ? GROUP BY status`,
      employee.id, month).map((r) => [r.status, r.n]));
    const unpaid = (counts.absent ?? 0) + (counts.half ?? 0) / 2;
    const deduction = Math.min(employee.salary, Math.round((employee.salary * unpaid) / 30));
    const sold = employee.user_id ? one(`SELECT COALESCE(SUM(taxable), 0) AS n FROM invoices
        WHERE created_by = ? AND cancelled_at IS NULL AND substr(date(created_at, '+330 minutes'), 1, 7) = ?`,
      employee.user_id, month).n : 0;
    return {
      month, salary: employee.salary, deduction, sold, counts,
      commission: Math.round((sold * employee.commission_bp) / 10000), advance: advanceBalance(employee.id),
    };
  }
  const readMonth = (value) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '') || value > today().slice(0, 7)) throw bad('Choose a valid month');
    return value;
  };
  route('GET', '/api/employees/:id/pay', 'admin', ({ params, query }) =>
    payFor(must('employees', params[0], 'Employee'), readMonth(query.get('month'))));
  route('POST', '/api/employees/:id/pay', 'admin', ({ body, params, user }) => tx(() => {
    const employee = must('employees', params[0], 'Employee');
    const pay = payFor(employee, readMonth(body.month));
    const earned = pay.salary - pay.deduction;
    const recovery = money(body.recovery, 'Advance recovery', { max: Math.min(pay.advance, earned + pay.commission) });
    const net = earned + pay.commission - recovery;
    const paymentMode = mode(body.mode);
    const id = unique(() => insert('payslips', {
      employee_id: employee.id, month: pay.month, salary: pay.salary, deduction: pay.deduction,
      commission: pay.commission, recovery, net, mode: paymentMode, created_at: stamp(),
    }), 'This month is already paid for this employee');
    post(user, { memo: `Salary ${pay.month}: ${employee.name}`, refType: 'staff', refId: id,
      lines: [['5300', earned, 0], ['5310', pay.commission, 0], ['1230', 0, recovery], [cashAccount(paymentMode), 0, net]] });
    return { id };
  }));
}
