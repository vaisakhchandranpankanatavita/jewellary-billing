import {
  el, api, guard, show, heading, panel, figures, table, searchable, status, button, action, field, fields, values,
  formDialog, letterhead, totalsList, toast, modeField, rupees, grams, date, when, today, state,
} from '../ui.js';

const actions = (...list) => el('div', { className: 'row' }, list);

// ---- purchases --------------------------------------------------------------
export async function purchases() {
  const [{ rows }, { rows: suppliers }] = await Promise.all([api('/api/purchases'), api('/api/suppliers')]);
  const addSupplier = () => formDialog('Add supplier', [
    { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' },
    { name: 'gstin', label: 'GSTIN' }, { name: 'address', label: 'Address' },
  ], 'Add supplier', async (data) => { await api('/api/suppliers', data); await purchases(); });
  const addPurchase = () => {
    if (!suppliers.length) throw new Error('Add a supplier first');
    formDialog('Record a purchase', [
      { name: 'supplierId', label: 'Supplier', options: suppliers.map((s) => [s.id, s.name]) },
      { name: 'billNo', label: 'Supplier bill number', required: true },
      { name: 'billDate', label: 'Bill date', type: 'date', required: true, value: today() },
      { name: 'taxable', label: 'Value before GST ₹', type: 'number', required: true },
      { name: 'gst', label: 'GST on the bill ₹', type: 'number' },
      { name: 'paid', label: 'Paid now ₹', type: 'number' }, modeField(),
      { name: 'note', label: 'Note', full: true },
    ], 'Save purchase', async (data) => { await api('/api/purchases', data); await purchases(); });
  };
  const pay = (p) => formDialog(`Pay ${p.supplier}`, [
    { name: 'amount', label: 'Amount ₹', type: 'number', required: true, value: (p.total - p.paid) / 100 }, modeField(),
  ], 'Record payment', async (data) => { await api(`/api/purchases/${p.id}/pay`, data); await purchases(); });

  show(heading('Purchases', button('Add supplier', addSupplier, 'ghost'), button('Record purchase', addPurchase)),
    figures([['Suppliers', suppliers.length], ['Owed to suppliers', rupees(rows.reduce((s, p) => s + p.total - p.paid, 0))]]),
    panel('Purchase bills', searchable([['Date'], ['Supplier'], ['Bill no'], ['Value', 'num'], ['GST', 'num'], ['Tagged to stock', 'num'], ['Due', 'num'], ['', 'num']], rows,
      (p) => [date(p.bill_date), p.supplier, p.bill_no, rupees(p.taxable), rupees(p.gst), rupees(p.tagged), rupees(p.total - p.paid),
        p.total > p.paid ? action('Pay', () => pay(p)) : status('paid')],
      'Search purchases', 'No purchases yet. After recording one, add its pieces under Items.')),
    panel('Suppliers', table([['Name'], ['Phone'], ['GSTIN'], ['Address', 'wrap']],
      suppliers.map((s) => [s.name, s.phone, s.gstin, s.address]))));
}

// ---- cash and bank ----------------------------------------------------------
export async function accounts() {
  const data = await api('/api/vouchers');
  const add = () => formDialog('New voucher', [
    { name: 'kind', label: 'Type', options: [['expense', 'Expense'], ['income', 'Other income'], ['capital', 'Owner puts money in'],
      ['drawing', 'Owner takes money out'], ['deposit', 'Cash deposited to bank'], ['withdrawal', 'Cash withdrawn from bank']] },
    { name: 'account', label: 'Expense head', options: data.expenseAccounts.map((a) => [a.code, a.name]) },
    { name: 'amount', label: 'Amount ₹', type: 'number', required: true },
    modeField(), { name: 'memo', label: 'Description', required: true, full: true },
  ], 'Save voucher', async (input) => { await api('/api/vouchers', input); await accounts(); });
  const undo = async (v) => { await api(`/api/vouchers/${v.id}/reverse`, {}); toast('Reversing entry added'); await accounts(); };
  show(heading('Cash and bank', button('New voucher', add)),
    figures([['Cash in hand', rupees(data.balances.cash)], ['Bank', rupees(data.balances.bank)]]),
    panel('Vouchers', table([['Date'], ['Description', 'wrap'], ['Amount', 'num'], ['', 'num']], data.rows.map((v) => [
      date(v.day), v.memo, rupees(v.amount),
      v.reverses ? status('reversal') : v.reversed ? status('reversed') : action('Reverse', () => undo(v))]),
    'No vouchers yet. Sales, purchases and payments are booked automatically.')));
}

// ---- staff and payroll ------------------------------------------------------
export async function staff(on = today()) {
  const [data, { users }] = await Promise.all([api(`/api/employees?day=${on}`), api('/api/users')]);
  const post = async (path, input) => { await api(path, input); await staff(on); };
  const add = () => formDialog('Add employee', [
    { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' }, { name: 'job', label: 'Job title' },
    { name: 'salary', label: 'Monthly salary ₹', type: 'number', required: true },
    { name: 'commission', label: 'Commission % on own sales', type: 'number' },
    { name: 'userId', label: 'Billing login', options: [['', 'None'], ...users.map((u) => [u.id, u.username])] },
  ], 'Add employee', (input) => post('/api/employees', input));
  const advance = (e) => formDialog(`Advance to ${e.name}`, [
    { name: 'amount', label: 'Amount ₹', type: 'number', required: true }, modeField(),
  ], 'Give advance', (input) => post(`/api/employees/${e.id}/advance`, input));
  const pay = async (e) => {
    const month = field({ label: 'Month', name: 'month', type: 'month', value: on.slice(0, 7), max: today().slice(0, 7), required: true });
    const preview = el('div');
    const load = guard(async () => {
      const p = await api(`/api/employees/${e.id}/pay?month=${month.querySelector('input').value}`);
      preview.replaceChildren(totalsList([['Salary', p.salary], ['Absence deduction', -p.deduction], ['Commission', p.commission]],
        'Earned', p.salary - p.deduction + p.commission), el('p', { className: 'muted' }, `Advance outstanding ${rupees(p.advance)}`));
    });
    month.addEventListener('change', load);
    formDialog(`Pay salary to ${e.name}`, el('div', { className: 'stack' }, month, preview,
      fields([{ name: 'recovery', label: 'Recover from advance ₹', type: 'number' }, modeField()])),
    'Pay salary', (input) => post(`/api/employees/${e.id}/pay`, input));
    await load();
  };
  const attendance = (e) => {
    const box = field({ label: `Attendance for ${e.name}`, options: [['', 'Not marked'], ['present', 'Present'], ['half', 'Half day'], ['leave', 'Paid leave'], ['absent', 'Absent']],
      value: e.attendance ?? '', onchange: guard(async (event) => {
        if (event.target.value) await post(`/api/employees/${e.id}/attendance`, { day: on, status: event.target.value });
      }) });
    box.querySelector('span').hidden = true;
    box.querySelector('select').setAttribute('aria-label', `Attendance for ${e.name}`);
    return box;
  };
  const slip = async (p) => {
    const shop = await api('/api/settings');
    show(heading('Payslip', button('Print', () => window.print()), button('Back', () => staff(on), 'ghost')),
      el('article', { className: 'document' }, letterhead(shop, 'Payslip', p.month, [p.name, p.job]),
        totalsList([['Salary', p.salary], ['Absence deduction', -p.deduction], ['Commission', p.commission], ['Advance recovered', -p.recovery]], `Net paid by ${p.mode}`, p.net)));
  };
  const dayPicker = field({ label: 'Attendance date', type: 'date', value: on, max: today(), onchange: guard((e) => staff(e.target.value || today())) });
  show(heading('Staff and payroll', button('Add employee', add)),
    panel('Team', [el('div', { className: 'row' }, dayPicker), table([['Name'], ['Job'], ['Salary', 'num'], ['Commission', 'num'], ['Advance', 'num'], ['Attendance'], ['', 'num']],
      data.rows.map((e) => [e.name, e.job, rupees(e.salary), `${e.commission_bp / 100}%`, rupees(e.advance), attendance(e),
        actions(action('Advance', () => advance(e)), action('Pay salary', () => pay(e)))]), 'No employees yet.')]),
    panel('Payslips', table([['Month'], ['Employee'], ['Net paid', 'num'], ['', 'num']],
      data.payslips.map((p) => [p.month, p.name, rupees(p.net), action('Open', () => slip(p))]))));
}

// ---- reports ----------------------------------------------------------------
const REPORTS = [['sales', 'Sales register'], ['gst', 'GST summary by HSN'], ['collections', 'Collections'], ['dues', 'Customer dues'],
  ['purchases', 'Purchase register'], ['stock', 'Stock valuation'], ['oldgold', 'Old gold received'], ['daybook', 'Day book'],
  ['trial', 'Trial balance'], ['pnl', 'Profit and loss'], ['balancesheet', 'Balance sheet']];
const format = (value, type) => (value === null || value === undefined ? ''
  : type === 'money' ? rupees(value) : type === 'weight' ? grams(value) : String(value));

export async function reports() {
  const form = el('form', { className: 'row end' },
    field({ label: 'Report', name: 'report', options: REPORTS }),
    field({ label: 'From', name: 'from', type: 'date', value: `${today().slice(0, 8)}01`, required: true }),
    field({ label: 'To', name: 'to', type: 'date', value: today(), required: true }),
    el('button', {}, 'Show report'));
  const output = el('div');
  const load = guard(async () => {
    const { report, ...range } = values(form);
    const query = new URLSearchParams(range).toString();
    const data = await api(`/api/reports/${report}?${query}`);
    const columns = data.columns.map(([label, type]) => [label, type ? 'num' : '']);
    output.replaceChildren(
      ...(data.summary.length ? [figures(data.summary.map(([label, value, type]) => [label, format(value, type)]))] : []),
      panel(REPORTS.find(([key]) => key === report)[1],
        table(columns, data.rows.map((r) => r.map((v, i) => format(v, data.columns[i][1]))), 'No records for this period.'),
        el('a', { className: 'button ghost', href: `/api/reports/${report}?${query}&format=csv` }, 'Download CSV'),
        button('Print', () => window.print(), 'ghost')));
  });
  form.addEventListener('submit', load);
  form.querySelector('select').addEventListener('change', load);
  show(heading('Reports'), el('div', { className: 'noprint' }, panel(null, form)), output);
  await load();
}

// ---- settings ---------------------------------------------------------------
export async function settings() {
  const [shop, { users }, { branches }, activity] = await Promise.all([
    api('/api/settings'), api('/api/users'), api('/api/branches'), api('/api/activity'),
  ]);
  const shopForm = el('form', {}, fields([
    { name: 'shop_name', label: 'Shop name', value: shop.shop_name }, { name: 'shop_phone', label: 'Phone', value: shop.shop_phone },
    { name: 'shop_gstin', label: 'GSTIN', value: shop.shop_gstin },
    { name: 'shop_address', label: 'Address', value: shop.shop_address, full: true },
    { name: 'invoice_terms', label: 'Terms printed on bills', type: 'textarea', value: shop.invoice_terms, full: true },
    { name: 'repair_gst_percent', label: 'GST % on repairs', type: 'number', value: shop.repair_gst_percent, step: '1' },
    { name: 'low_stock_level', label: 'Warn when a category has fewer than', type: 'number', value: shop.low_stock_level, step: '1' },
  ]), el('div', { className: 'row' }, el('button', {}, 'Save shop details')));
  shopForm.className = 'stack';
  shopForm.addEventListener('submit', guard(async () => {
    const saved = await api('/api/settings', values(shopForm));
    document.getElementById('shopname').textContent = saved.shop_name || 'Jewellery Billing';
    toast('Shop details saved');
  }));
  const addUser = () => formDialog('Add a login', [
    { name: 'username', label: 'Username', required: true, autocomplete: 'off' },
    { name: 'password', label: 'Password (8+ characters)', type: 'password', required: true, minLength: 8, autocomplete: 'new-password' },
    { name: 'role', label: 'Role', options: [['staff', 'Staff (counter)'], ['admin', 'Admin']] },
  ], 'Add login', async (data) => { await api('/api/users', data); await settings(); });
  const addBranch = () => formDialog('Add branch', [{ name: 'name', label: 'Branch name', required: true }],
    'Add branch', async (data) => { await api('/api/branches', data); await settings(); });
  const password = () => formDialog('Change your password', [
    { name: 'current', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password' },
    { name: 'password', label: 'New password', type: 'password', required: true, minLength: 8, autocomplete: 'new-password' },
  ], 'Change password', async (data) => { await api('/api/password', data); toast('Password changed'); });

  show(heading('Settings', button('Change password', password, 'ghost'),
    el('a', { className: 'button ghost', href: '/api/backup' }, 'Download backup')),
  panel('Shop details', shopForm),
  el('div', { className: 'two' },
    panel('Logins', table([['Username'], ['Role'], ['Status'], ['', 'num']], users.map((u) => [
      u.username, u.role, u.active ? 'Active' : 'Disabled',
      u.id !== state.user.id ? action(u.active ? 'Disable' : 'Enable', async () => {
        await api(`/api/users/${u.id}/active`, { active: !u.active }); await settings();
      }) : ''])), action('Add login', addUser)),
    panel('Branches', table([['Name']], branches.map((b) => [b.name])), action('Add branch', addBranch))),
  panel('Activity log', table([['When'], ['Who'], ['Action', 'wrap']],
    activity.rows.slice(0, 50).map((a) => [when(a.at), a.user, a.action]))));
}
