import {
  el, api, show, heading, panel, figures, table, searchable, status, button, action, fields, formDialog,
  customerFields, totalsList, letterhead, modeField, purityField, purityLabel, rupees, grams, date, daysAhead,
  today, isAdmin, emptyState, takeIntent, toast,
} from '../ui.js';
import { invoiceView, startBill } from './sales.js';
import { board, viewSwitch } from '../board.js';

// A new-record dialog that starts with the customer's details.
async function customerDialog(title, specs, submitLabel, onSubmit) {
  const customer = await customerFields({ full: true });
  formDialog(title, el('div', { className: 'stack' }, customer.node, fields(specs)), submitLabel,
    (data) => onSubmit({ ...data, ...customer.read() }));
}
const open = (row) => !['delivered', 'cancelled', 'redeemed', 'closed'].includes(row.status);
const due = (row) => (open(row) && row.due_date < today() ? status('overdue') : null);
const actions = (...list) => el('div', { className: 'row' }, list);
function tellCustomer(row, message) {
  const phone = (row.phone ?? '').replace(/\D/g, '');
  if (phone.length < 10) return null;
  return el('a', { className: 'link', target: '_blank', rel: 'noopener noreferrer',
    href: `https://wa.me/${phone.length === 10 ? '91' : ''}${phone}?text=${encodeURIComponent(message)}` }, 'WhatsApp');
}
const nextButton = (label, run) => button(label, run, 'wide ghost');

// ---- customer orders ------------------------------------------------------
export async function orders(view = 'board') {
  const [{ rows }, { rows: workers }] = await Promise.all([api('/api/orders'), api('/api/karigars')]);
  const karigarOptions = [['', 'Not assigned'], ...workers.map((k) => [k.id, k.name])];
  const refresh = () => orders(view);
  const add = () => customerDialog('New customer order', [
    { name: 'description', label: 'Design details', type: 'textarea', required: true, full: true },
    purityField(), { name: 'weight', label: 'Approximate weight g', type: 'number' },
    { name: 'estimate', label: 'Estimated price ₹', type: 'number' },
    { name: 'dueDate', label: 'Delivery date', type: 'date', required: true, value: daysAhead(14) },
    { name: 'karigarId', label: 'Karigar', options: karigarOptions },
    { name: 'advance', label: 'Advance ₹', type: 'number' }, modeField(),
  ], 'Create order', async (data) => { await api('/api/orders', data); toast('Order created'); await refresh(); });
  const post = async (path, data) => { await api(path, data); await refresh(); };
  const move = (o, next, message) => async () => {
    await post(`/api/orders/${o.id}/status`, { status: next });
    toast(message);
  };
  const update = (o) => formDialog(`Update ${o.number}`, [
    { name: 'status', label: 'Status', options: [['new', 'New'], ['in_progress', 'In progress'], ['ready', 'Ready']], value: o.status },
    { name: 'karigarId', label: 'Karigar', options: karigarOptions, value: o.karigar_id ?? '' },
  ], 'Save changes', (data) => post(`/api/orders/${o.id}/status`, data));
  const advance = (o) => formDialog(`Advance for ${o.number}`, [
    { name: 'amount', label: 'Amount ₹', type: 'number', required: true }, modeField(),
  ], 'Receive advance', (data) => post(`/api/orders/${o.id}/advance`, data));
  const cancel = (o) => formDialog(`Cancel ${o.number}`, [modeField({ label: `Refund ${rupees(o.advance)} by` })],
    'Cancel order', (data) => post(`/api/orders/${o.id}/cancel`, data));
  const menu = (o) => [action('Edit', () => update(o)), action('Add advance', () => advance(o)),
    isAdmin() && action('Cancel', () => cancel(o))];

  const card = (o) => ({
    title: o.description,
    sub: `${o.customer}, ${purityLabel(o.purity)} ${grams(o.weight_mg)}${o.karigar ? `, with ${o.karigar}` : ''}`,
    facts: o.advance ? `Advance ${rupees(o.advance)}` : 'No advance yet',
    next: o.status === 'new' ? nextButton('Start work', move(o, 'in_progress', `${o.number} is in progress`))
      : o.status === 'in_progress' ? nextButton('Mark ready', move(o, 'ready', `${o.number} is ready`))
        : nextButton('Bill and deliver', () => {
          startBill({ phone: o.phone, orderId: o.id });
          toast('Add the finished piece to this bill. Add it under Items first if needed.');
        }),
    more: [...menu(o), o.status === 'ready' && tellCustomer(o, `Your order ${o.number} is ready for collection.`)],
  });

  const body = view === 'list'
    ? panel(null, searchable([['No.'], ['Customer'], ['Design', 'wrap'], ['Karigar'], ['Advance', 'num'], ['Due'], ['Status'], ['', 'num']], rows,
      (o) => [o.number, o.customer, `${o.description}, ${purityLabel(o.purity)} ${grams(o.weight_mg)}`, o.karigar ?? '—',
        rupees(o.advance), actions(date(o.due_date), due(o)), status(o.status), open(o) ? actions(menu(o)) : ''],
      'Search orders', 'No orders yet.'))
    : rows.some(open) ? board([['new', 'New', 'No new orders'], ['in_progress', 'In progress', 'Nothing being made'],
      ['ready', 'Ready to deliver', 'Nothing waiting']], rows, card)
      : emptyState('No open orders', 'Take a custom order with its design, delivery date and advance.', button('New order', add));

  show(heading('Customer orders', viewSwitch(view, (next) => orders(next)), button('New order', add)), body);
  if (takeIntent() === 'new') await add();
}

// ---- repairs --------------------------------------------------------------
export async function repairs(view = 'board') {
  const { rows } = await api('/api/repairs');
  const refresh = () => repairs(view);
  const post = async (path, data) => { const result = await api(path, data); await refresh(); return result; };
  const add = () => customerDialog('Receive a repair', [
    { name: 'article', label: 'Article', required: true }, { name: 'weight', label: 'Weight received g', type: 'number', required: true },
    { name: 'work', label: 'Work needed', type: 'textarea', required: true, full: true },
    { name: 'charge', label: 'Estimated charge ₹', type: 'number' },
    { name: 'dueDate', label: 'Promised date', type: 'date', required: true, value: daysAhead(7) },
  ], 'Receive repair', async (data) => { await post('/api/repairs', data); toast('Repair received'); });
  const move = (r, next, message) => async () => {
    await post(`/api/repairs/${r.id}/status`, { status: next });
    toast(message);
  };
  const update = (r) => formDialog(`Update ${r.number}`, [
    { name: 'status', label: 'Status', options: [['received', 'Received'], ['in_progress', 'In progress'], ['ready', 'Ready'], ['cancelled', 'Cancelled']], value: r.status },
  ], 'Save changes', (data) => post(`/api/repairs/${r.id}/status`, data));
  const deliver = (r) => formDialog(`Hand over ${r.number}`, [
    { name: 'charge', label: 'Charge before GST ₹ (0 if free)', type: 'number', required: true, value: r.charge / 100 }, modeField(),
  ], 'Deliver and bill', async (data) => {
    const { invoiceId } = await post(`/api/repairs/${r.id}/deliver`, data);
    if (invoiceId) invoiceView(await api(`/api/invoices/${invoiceId}`));
  });
  const card = (r) => ({
    title: r.article,
    sub: `${r.customer}, ${grams(r.weight_mg)}. ${r.work}`,
    facts: r.charge ? `Estimate ${rupees(r.charge)}` : null,
    next: r.status === 'received' ? nextButton('Start work', move(r, 'in_progress', `${r.number} is in progress`))
      : r.status === 'in_progress' ? nextButton('Mark ready', move(r, 'ready', `${r.number} is ready`))
        : nextButton('Hand over and bill', () => deliver(r)),
    more: [action('Edit', () => update(r)), r.status !== 'ready' && action('Hand over', () => deliver(r)),
      r.status === 'ready' && tellCustomer(r, `Your repair ${r.number} is ready for collection.`)],
  });

  const body = view === 'list'
    ? panel(null, searchable([['No.'], ['Customer'], ['Article and work', 'wrap'], ['Weight', 'num'], ['Charge', 'num'], ['Due'], ['Status'], ['', 'num']], rows,
      (r) => [r.number, r.customer, `${r.article}: ${r.work}`, grams(r.weight_mg), rupees(r.charge),
        actions(date(r.due_date), due(r)), status(r.status),
        open(r) ? actions(action('Update', () => update(r)), action('Deliver', () => deliver(r))) : ''],
      'Search repairs', 'No repairs yet.'))
    : rows.some(open) ? board([['received', 'Received', 'Nothing waiting to start'], ['in_progress', 'In progress', 'Nothing on the bench'],
      ['ready', 'Ready to collect', 'Nothing waiting']], rows, card)
      : emptyState('No open repairs', 'Record the article, its weight and the promised date.', button('Receive repair', add));

  show(heading('Repairs', viewSwitch(view, (next) => repairs(next)), button('Receive repair', add)), body);
  if (takeIntent() === 'new') await add();
}

// ---- karigars -------------------------------------------------------------
export async function karigars() {
  const { rows } = await api('/api/karigars');
  const add = () => formDialog('Add karigar', [
    { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone' },
  ], 'Add karigar', async (data) => { await api('/api/karigars', data); await karigars(); });
  show(heading('Karigars', isAdmin() && button('Add karigar', add)),
    panel(null, table([['Name'], ['Phone'], ['Fine metal held', 'num'], ['Labour due', 'num'], ['', 'num']],
      rows.map((k) => [k.name, k.phone, grams(k.fine_mg), rupees(k.labour_due), isAdmin() ? action('Open', () => karigarView(k.id)) : '']),
      'No karigars yet.')));
}
async function karigarView(id) {
  const { karigar, entries } = await api(`/api/karigars/${id}`);
  const entry = (type, title, specs, label) => () => formDialog(title, specs, label, async (data) => {
    await api(`/api/karigars/${id}/entries`, { ...data, type });
    await karigarView(id);
  });
  const metal = [
    { name: 'weight', label: 'Weight g', type: 'number', required: true },
    { name: 'purity', label: 'Purity %', type: 'number', required: true, value: 91.6 },
    { name: 'note', label: 'Job or note', full: true },
  ];
  show(heading(karigar.name,
    button('Issue metal', entry('issue', 'Issue metal', metal, 'Record issue')),
    button('Receive work', entry('receive', 'Receive finished work', [...metal,
      { name: 'wastage', label: 'Wastage allowed g', type: 'number' }, { name: 'amount', label: 'Labour charge ₹', type: 'number' }], 'Record receipt'), 'ghost'),
    button('Pay labour', entry('payment', 'Pay labour', [{ name: 'amount', label: 'Amount ₹', type: 'number', required: true, value: karigar.labour_due / 100 }, modeField(), { name: 'note', label: 'Note' }], 'Record payment'), 'ghost'),
    button('Back', karigars, 'ghost')),
  figures([['Fine metal held by karigar', grams(karigar.fine_mg)], ['Labour due', rupees(karigar.labour_due)]]),
  panel('Ledger', table([['Date'], ['Type'], ['Weight', 'num'], ['Purity', 'num'], ['Wastage', 'num'], ['Amount', 'num'], ['Note', 'wrap']],
    entries.map((e) => [date(e.created_at), { issue: 'Metal issued', receive: 'Work received', payment: 'Labour paid' }[e.type],
      e.weight_mg ? grams(e.weight_mg) : '', e.fineness_bp ? `${e.fineness_bp / 100}%` : '',
      e.wastage_mg ? grams(e.wastage_mg) : '', e.amount ? rupees(e.amount) : '', e.note]), 'No entries yet.')));
}

// ---- savings schemes ------------------------------------------------------
export async function schemes() {
  const { rows } = await api('/api/schemes');
  const post = async (path, data) => { await api(path, data); await schemes(); };
  const add = () => customerDialog('New savings scheme', [
    { name: 'monthly', label: 'Monthly instalment ₹', type: 'number', required: true },
    { name: 'months', label: 'Months (up to 11)', type: 'number', required: true, min: '1', max: '11', step: '1', value: 11 },
    { name: 'bonus', label: 'Bonus when all paid ₹', type: 'number' }, modeField({ label: 'First instalment by' }),
  ], 'Start scheme', (data) => post('/api/schemes', data));
  const collect = (s) => formDialog(`Collect ${rupees(s.monthly)} for ${s.number}`, [modeField()],
    'Collect instalment', (data) => post(`/api/schemes/${s.id}/collect`, data));
  const close = (s) => formDialog(`Close ${s.number}`, [modeField({ label: `Refund ${rupees(s.paid)} by` })],
    'Close and refund', (data) => post(`/api/schemes/${s.id}/close`, data));
  show(heading('Savings schemes', button('New scheme', add)),
    el('p', { className: 'lede' }, 'Deposit schemes are regulated. Confirm your terms with your accountant. Redeem a scheme from New bill.'),
    panel(null, searchable([['No.'], ['Member'], ['Instalment', 'num'], ['Paid', 'num'], ['Collected', 'num'], ['Value today', 'num'], ['Status'], ['', 'num']], rows,
      (s) => [s.number, s.customer, rupees(s.monthly), `${s.count} of ${s.months}`, rupees(s.paid),
        s.status === 'active' ? rupees(s.value) : '—', status(s.status),
        s.status === 'active' ? actions(s.count < s.months && action('Collect', () => collect(s)), isAdmin() && action('Close', () => close(s))) : ''],
      'Search schemes', 'No schemes yet.')));
}

// ---- gold loans -----------------------------------------------------------
export async function loans() {
  const { rows } = await api('/api/loans');
  const add = () => customerDialog('New gold loan', [
    { name: 'pledge', label: 'Pledged articles', type: 'textarea', required: true, full: true },
    purityField(), { name: 'grossWeight', label: 'Gross weight g', type: 'number', required: true },
    { name: 'netWeight', label: 'Net gold weight g', type: 'number', required: true },
    { name: 'principal', label: 'Loan amount ₹ (up to 75% of value)', type: 'number', required: true },
    { name: 'interest', label: 'Interest % per month', type: 'number', required: true, value: 1.5 },
    { name: 'dueDate', label: 'Due date', type: 'date', required: true, value: daysAhead(180) },
    modeField({ label: 'Paid to customer by' }),
  ], 'Give loan', async (data) => { const { id } = await api('/api/loans', data); await loanView(id); });
  const active = rows.filter((l) => l.status === 'open');
  show(heading('Gold loans', button('New loan', add)),
    figures([['Open loans', active.length], ['Principal outstanding', rupees(active.reduce((s, l) => s + l.outstanding, 0))],
      ['Interest due today', rupees(active.reduce((s, l) => s + l.interest_now, 0))]]),
    el('p', { className: 'lede' }, 'Lending against gold needs the right licence. Check yours before using this.'),
    panel(null, searchable([['No.'], ['Borrower'], ['Pledge', 'wrap'], ['Outstanding', 'num'], ['Interest', 'num'], ['Due'], ['Status'], ['', 'num']], rows,
      (l) => [l.number, l.customer, l.pledge, rupees(l.outstanding), rupees(l.interest_now),
        actions(date(l.due_date), due(l)), status(l.status), action('Open', () => loanView(l.id))],
      'Search loans', 'No loans yet.')));
}
async function loanView(id) {
  const loan = await api(`/api/loans/${id}`);
  const pay = () => formDialog(`Payment on ${loan.number}`, [
    { name: 'amount', label: `Amount ₹ (interest ${rupees(loan.interest_now)} is cleared first)`, type: 'number', required: true, full: true }, modeField(),
  ], 'Receive payment', async (data) => {
    const result = await api(`/api/loans/${id}/pay`, data);
    if (result.closed) toast('Loan closed. Return the pledged articles.');
    await loanView(id);
  });
  const renew = () => formDialog(`Renew ${loan.number}`, [
    { name: 'dueDate', label: 'New due date', type: 'date', required: true, value: daysAhead(180) },
  ], 'Renew loan', async (data) => { await api(`/api/loans/${id}/renew`, data); await loanView(id); });
  show(heading(loan.number, loan.status === 'open' && button('Receive payment', pay),
    loan.status === 'open' && button('Renew', renew, 'ghost'), button('Print', () => window.print(), 'ghost'), button('Back', loans, 'ghost')),
  el('article', { className: 'document' },
    letterhead(loan.shop, loan.status === 'closed' ? 'Gold loan release receipt' : 'Gold loan ticket', loan.number,
      [`Given ${date(loan.start_date)}`, loan.status === 'closed' ? `Closed ${date(loan.closed_at)}` : `Due ${date(loan.due_date)}`]),
    el('div', {}, el('h3', {}, loan.customer.name), el('p', {}, loan.customer.address), el('p', {}, loan.customer.phone)),
    table([['Pledged articles', 'wrap'], ['Purity'], ['Gross', 'num'], ['Net', 'num'], ['Value at loan', 'num']],
      [[loan.pledge, purityLabel(loan.purity), grams(loan.gross_mg), grams(loan.net_mg), rupees(loan.value)]]),
    totalsList([['Loan amount', loan.principal], ['Principal outstanding', loan.outstanding], [`Interest today at ${loan.rate_bp / 100}% a month`, loan.interest_now]],
      'Amount to close today', loan.outstanding + loan.interest_now),
    table([['Date'], ['Mode'], ['Interest', 'num'], ['Principal', 'num']],
      loan.payments.map((p) => [date(p.created_at), p.mode, rupees(p.interest), rupees(p.principal)]), 'No payments yet.')));
}
