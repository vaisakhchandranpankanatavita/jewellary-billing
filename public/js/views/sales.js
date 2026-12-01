import {
  el, api, guard, show, heading, panel, figures, table, searchable, status, button, action, field, fields, values,
  formDialog, customerFields, totalsList, letterhead, toast, modeField, rupees, grams, date, when, isAdmin, purityLabel,
  emptyState, staleRates, go, MODES, sku,
} from '../ui.js';

const draft = { itemIds: [], oldGold: [], prefill: null };

// Open the billing counter with a piece or a customer already filled in.
export function addToBill(id) {
  if (!draft.itemIds.includes(id)) draft.itemIds.push(id);
  go('bill');
}
export function startBill(prefill) {
  draft.prefill = prefill;
  go('bill');
}

// ---- billing counter ------------------------------------------------------
export async function newBill() {
  const [{ items }, customer, orderList, schemeList, rateNotice] = await Promise.all([
    api('/api/items'), customerFields(), api('/api/orders'), api('/api/schemes'), staleRates(),
  ]);
  draft.itemIds = draft.itemIds.filter((id) => items.some((i) => i.id === id));
  let quoted = null;
  let sequence = 0;
  let member = null;
  let category = 'All';
  let quickMode = null;

  const tray = el('div', { className: 'tray' });
  const chips = el('div', { className: 'chips', role: 'group', 'aria-label': 'Filter by category' });
  const trayNote = el('p', { className: 'muted', role: 'status' });
  const lines = el('div');
  const oldList = el('div');
  const totalsBox = el('div');
  const grandTotal = el('b', {}, rupees(0));
  // On narrow screens the bill sits below the pieces, so keep a way to it in view.
  const jump = el('button', { type: 'button', className: 'jump', hidden: true,
    onclick: () => document.querySelector('#main form.ticket').scrollIntoView({ behavior: 'smooth' }) });
  const count = el('span', { className: 'count' }, '0 pieces');
  const showJump = () => {
    const count = draft.itemIds.length;
    pieces.textContent = `${count} ${count === 1 ? 'piece' : 'pieces'}`;
    jump.hidden = !count;
    jump.textContent = `View bill: ${count} ${count === 1 ? 'piece' : 'pieces'}${quoted ? `, ${rupees(quoted.total)}` : ''}`;
  };
  const pieces = count;
  const gstNote = el('small', { className: 'muted' });
  const hint = el('p', { className: 'status-bar', role: 'status' });
  const search = el('input', { type: 'search', className: 'finder', autofocus: true,
    placeholder: 'Scan a tag, or type a name, category or HUID', 'aria-label': 'Find item' });
  const discount = field({ label: 'Discount ₹', name: 'discount', type: 'number', oninput: () => update() });
  const interState = el('input', { type: 'checkbox', onchange: () => update() });
  const linked = fields([
    { name: 'orderId', label: 'Use order advance', options: [['', 'None']], onchange: () => settle() },
    { name: 'schemeId', label: 'Redeem savings scheme', options: [['', 'None']], onchange: () => settle() },
  ]);
  const payRows = MODES.map((m) => ({
    mode: m,
    input: el('input', { type: 'number', min: '0', step: '0.01', 'aria-label': `${m} amount`,
      oninput: () => { quickMode = null; drawQuick(); drawBalance(); } }),
  }));
  const quick = el('div', { className: 'seg', role: 'group', 'aria-label': 'Take the full amount by' });
  const split = el('details', { className: 'more' }, el('summary', {}, 'Split or part payment'),
    el('div', { className: 'fields' }, payRows.map((p) => el('label', {}, el('span', {}, `${p.mode} ₹`), p.input))));
  const save = el('button', { type: 'button', className: 'wide cta', onclick: guard(() => saveBill(true)) }, 'Save & Print Bill', el('kbd', {}, 'F9'));
  const saveOnly = el('button', { type: 'button', className: 'ghost small', onclick: guard(() => saveBill(false)) }, 'Save without printing');
  const select = (name) => linked.querySelector(`[name=${name}]`);

  const payload = () => ({
    itemIds: draft.itemIds, oldGold: draft.oldGold, discount: discount.querySelector('input').value,
    interState: interState.checked, orderId: select('orderId').value || undefined,
    schemeId: select('schemeId').value || undefined,
  });
  function credits() {
    const order = orderList.rows.find((o) => String(o.id) === select('orderId').value);
    const scheme = schemeList.rows.find((s) => String(s.id) === select('schemeId').value);
    return member ? (order?.advance ?? 0) + (scheme?.value ?? 0) : 0;
  }
  const payable = () => (quoted ? Math.max(0, quoted.total - quoted.oldGoldTotal - credits()) : 0);
  const paying = () => payRows.reduce((s, p) => s + Math.round(Number(p.input.value || 0) * 100), 0);

  // One tap takes the whole amount by one method; "Pay later" leaves it on credit.
  function fillQuick() {
    if (!quickMode) return;
    for (const p of payRows) p.input.value = p.mode === quickMode && payable() ? (payable() / 100).toFixed(2) : '';
  }
  function drawQuick() {
    quick.replaceChildren(...[...MODES, 'Pay later'].map((m) => el('button', {
      type: 'button', className: 'seg-btn', 'aria-pressed': String(quickMode === m),
      onclick: () => {
        quickMode = quickMode === m ? null : m;
        if (!quickMode || quickMode === 'Pay later') for (const p of payRows) p.input.value = '';
        settle();
      },
    }, m === 'Bank transfer' ? 'Bank' : m)));
  }
  function settle() {
    if (quickMode !== 'Pay later') fillQuick();
    drawQuick();
    drawBalance();
  }

  // Always say what is still needed before the bill can be saved.
  function drawBalance() {
    const left = payable() - paying();
    const { name, phone, pan } = customer.read();
    const needsPan = quoted && quoted.total >= 20000000 && !pan.trim();
    if (needsPan) moreCustomer.open = true;
    const paidText = !quoted ? '' : left === 0 ? 'paid in full' : `${rupees(left)} on credit`;
    const missing = !draft.itemIds.length ? 'Add a piece to start the bill'
      : !quoted ? 'Check the message above the totals'
        : !name.trim() ? 'Enter the customer name'
          : needsPan ? 'Add the customer PAN: bills of ₹2,00,000 or more need it'
            : left < 0 ? 'Reduce the payment amount'
            : left > 0 && !phone.trim() ? 'Add a phone number to give credit, or take full payment' : '';
    showJump();
    hint.textContent = missing || `Ready to save, ${paidText}`;
    hint.className = `status-bar${missing ? (left < 0 ? ' bad' : '') : ' ready'}`;
    save.disabled = Boolean(missing);
    saveOnly.disabled = Boolean(missing);
  }

  function drawChips() {
    const names = ['All', ...[...new Set(items.map((i) => i.category))].sort()];
    chips.replaceChildren(...names.map((name) => el('button', {
      type: 'button', className: 'chip', 'aria-pressed': String(category === name),
      onclick: () => { category = name; drawChips(); drawTray(); },
    }, name)));
  }
  const matching = () => {
    const term = search.value.trim().toLowerCase();
    return items.filter((i) => (category === 'All' || i.category === category)
      && `${i.tag} ${i.name} ${i.category} ${i.huid}`.toLowerCase().includes(term));
  };
  function drawTray() {
    const matches = matching();
    trayNote.textContent = matches.length > 24 ? `Showing 24 of ${matches.length}. Search to narrow the list.` : '';
    if (!matches.length) {
      tray.replaceChildren(items.length
        ? emptyState('No matching pieces', 'Try another tag, name or category.')
        : emptyState('No pieces in stock', 'Add stock before making a bill.', isAdmin() && button('Add stock', () => go('stock', 'new'))));
      return;
    }
    tray.replaceChildren(...matches.slice(0, 24).map((i) => {
      const added = draft.itemIds.includes(i.id);
      return el('button', {
        type: 'button', className: `piece ${i.purity.startsWith('S') ? 'silver' : 'gold'}`,
        'aria-pressed': String(added), title: added ? 'On the bill. Click to remove.' : 'Click to add to the bill.',
        onclick: () => (added ? remove(i.id) : add(i.id)),
      },
      el('b', { className: 'piece-name' }, i.name),
      el('span', { className: 'piece-price' }, i.price === null ? 'Rate not set' : rupees(i.price)),
      el('span', { className: 'piece-meta' }, sku(i.tag), el('i', {}, `${purityLabel(i.purity)} · ${grams(i.net_mg)}`)),
      el('span', { className: 'piece-state' }, added ? '✓ Added' : 'Add to bill'));
    }));
  }
  function add(id) {
    draft.itemIds.push(id);
    search.value = '';
    drawTray();
    update();
  }
  function remove(id) {
    draft.itemIds = draft.itemIds.filter((x) => x !== id);
    drawTray();
    update();
  }
  const removeButton = (label, onclick) => el('button', {
    type: 'button', className: 'remove', 'aria-label': label, title: label, onclick,
  }, '×');

  function drawOldGold(priced = []) {
    oldList.replaceChildren(...draft.oldGold.map((g, i) => el('div', { className: 'line credit' },
      el('div', {}, el('b', {}, `Old gold: ${g.description}`), el('small', {}, `${g.netWeight} g at ${g.purity}%`)),
      el('span', { className: 'figure' }, priced[i] ? `−${rupees(priced[i].value)}` : ''),
      removeButton(`Remove old gold ${g.description}`, () => { draft.oldGold.splice(i, 1); drawOldGold(); update(); }))));
  }

  function drawLines(rows) {
    lines.replaceChildren(...rows.map((l) => el('div', { className: 'line' },
      el('div', {}, el('b', {}, l.name), el('small', {}, l.detail)),
      el('span', { className: 'figure', title: l.breakdown }, l.amount),
      removeButton(`Remove ${l.name}`, () => remove(l.id)))));
    if (!rows.length) lines.replaceChildren(el('p', { className: 'empty' }, 'Tap a piece to add it.'));
  }

  async function update() {
    const mine = ++sequence;
    quoted = null;
    const clear = () => { totalsBox.replaceChildren(); grandTotal.textContent = rupees(0); gstNote.textContent = ''; drawOldGold(); };
    if (!draft.itemIds.length) {
      drawLines([]);
      clear();
      settle();
      return;
    }
    drawBalance();
    try {
      const q = await api('/api/quote', payload());
      if (mine !== sequence) return;
      quoted = q;
      drawLines(q.lines.map((l) => ({
        id: l.id, name: l.name, amount: rupees(l.amount),
        detail: [sku(l.tag), ` · ${purityLabel(l.purity)} · ${grams(l.net_mg)} at ${rupees(l.rate_paise)}`],
        breakdown: `Metal ${rupees(l.metal)}, wastage ${rupees(l.wastage)}, making ${rupees(l.making)}, stone ${rupees(l.stone)}`,
      })));
      drawOldGold(q.oldGold);
      totalsBox.replaceChildren(el('dl', { className: 'totals' },
        [['Subtotal', q.subtotal], q.discount && ['Discount', -q.discount],
          ...(q.igst ? [['IGST 3%', q.igst]] : [['CGST 1.5%', q.cgst], ['SGST 1.5%', q.sgst]]),
          ['Round off', q.roundOff], q.oldGoldTotal && ['Less old gold', -q.oldGoldTotal]]
          .filter(Boolean).map(([label, value]) => el('div', {}, el('dt', {}, label), el('dd', {}, rupees(value))))));
      grandTotal.textContent = rupees(q.total);
      gstNote.textContent = `Includes GST ${rupees(q.cgst + q.sgst + q.igst)}`;
    } catch (error) {
      if (mine !== sequence) return;
      drawLines(draft.itemIds.map((id) => {
        const item = items.find((i) => i.id === id);
        return { id, name: item?.name ?? 'Item', detail: item ? sku(item.tag) : '', amount: '' };
      }));
      clear();
      totalsBox.replaceChildren(el('p', { className: 'warning', role: 'alert' }, error.message));
    }
    settle();
  }

  const addOldGold = () => formDialog('Add old gold in exchange', [
    { name: 'description', label: 'Description', required: true, full: true },
    { name: 'grossWeight', label: 'Gross weight g', type: 'number', required: true },
    { name: 'netWeight', label: 'Net weight g', type: 'number', required: true },
    { name: 'purity', label: 'Tested purity %', type: 'number', required: true, max: '100', value: 91.6 },
  ], 'Add to bill', async (data) => {
    draft.oldGold.push(data);
    await update();
  });

  customer.onMatch((match) => {
    member = match;
    const options = (name, rows) => select(name).replaceChildren(el('option', { value: '' }, 'None'),
      ...rows.map(([v, t]) => el('option', { value: v }, t)));
    const theirs = (row) => match && row.customer_id === match.id;
    const orderRows = orderList.rows.filter((o) => theirs(o) && o.advance > 0 && !['delivered', 'cancelled'].includes(o.status));
    const schemeRows = schemeList.rows.filter((s) => theirs(s) && s.status === 'active');
    options('orderId', orderRows.map((o) => [o.id, `${o.number}, ${rupees(o.advance)}`]));
    options('schemeId', schemeRows.map((s) => [s.id, `${s.number}, ${rupees(s.value)}`]));
    if (orderRows.length || schemeRows.length) {
      extras.open = true;
      toast(`${match.name} has an order advance or savings scheme you can use`);
    }
    settle();
  });
  customer.node.addEventListener('input', drawBalance);

  search.addEventListener('input', drawTray);
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const typed = search.value.trim().toLowerCase();
    if (!typed) return;
    const exact = items.find((i) => i.tag.toLowerCase() === typed);
    const only = matching();
    const found = exact ?? (only.length === 1 ? only[0] : null);
    if (!found) toast('Keep typing, or tap the piece you want', true);
    else if (draft.itemIds.includes(found.id)) toast(`${found.tag} is already on the bill`);
    else add(found.id);
  });

  const reset = () => { draft.itemIds = []; draft.oldGold = []; };
  const extras = el('details', { className: 'more' }, el('summary', {}, 'Discount, IGST, advance or scheme'),
    el('div', { className: 'stack' }, discount, el('label', { className: 'check' }, interState, 'Inter-state sale (IGST)'), linked));
  const estimate = button('Save as estimate', async () => {
    if (!quoted) throw new Error('Add a piece first');
    const { id } = await api('/api/estimates', { ...payload(), customer: customer.read() });
    reset();
    await estimateView(id);
  }, 'ghost small');

  // Phone and name are what a bill needs; the rest opens on demand.
  const moreCustomer = el('details', { className: 'more full' }, el('summary', {}, 'Address, PAN and GSTIN'),
    el('div', { className: 'fields' }));
  for (const name of ['address', 'pan', 'gstin']) {
    moreCustomer.querySelector('.fields').append(customer.node.querySelector(`[name=${name}]`).closest('label'));
  }
  // The fields stay inside the customer block, so reading the customer still finds them.
  customer.node.append(moreCustomer);
  const step = (number, title, ...content) => el('section', { className: 'step' },
    el('h2', {}, el('span', { 'aria-hidden': 'true' }, String(number)), title), content);
  const ticket = el('form', { className: 'ticket', 'aria-label': 'Current bill' },
    el('header', { className: 'ticket-head' }, el('h2', {}, 'Summary'), count),
    el('div', { className: 'ticket-body' },
      step(1, 'Pieces', lines, oldList, action('+ Old gold exchange', addOldGold)),
      step(2, 'Customer', customer.node),
      step(3, 'Payment', quick, split, extras)),
    el('div', { className: 'ticket-foot' },
      el('details', { className: 'more breakdown' }, el('summary', {}, 'Price details'), totalsBox),
      el('div', { className: 'grand-line' }, el('span', {}, 'Bill total'), grandTotal),
      el('div', { className: 'grand-sub' }, gstNote),
      hint, save, el('div', { className: 'save-more' }, saveOnly, estimate)));
  async function saveBill(print) {
    if (save.disabled) return;
    save.disabled = true;
    saveOnly.disabled = true;
    try {
      const invoice = await api('/api/invoices', {
        ...payload(), customer: customer.read(), expectedTotal: quoted.total,
        payments: payRows.map((p) => ({ mode: p.mode, amount: p.input.value })),
      });
      reset();
      toast(`Bill ${invoice.number} saved`);
      invoiceView(invoice);
      if (print) setTimeout(() => window.print(), 350);
    } catch (error) {
      await update();
      throw error;
    }
  }
  ticket.addEventListener('submit', guard(() => saveBill(false)));

  show(el('div', { className: 'pos' },
    el('div', { className: 'counter' },
      heading('New bill', button('Clear bill', () => { reset(); return newBill(); }, 'ghost')),
      rateNotice,
      el('div', { className: 'finder-bar' }, search, el('div', { className: 'finder-filters' }, chips,
        el('small', { className: 'muted' }, 'Prices are before GST'))),
      tray, trayNote, jump),
    ticket));
  drawChips();
  drawTray();
  await update();

  if (draft.prefill) {
    const { phone, orderId } = draft.prefill;
    draft.prefill = null;
    const input = customer.node.querySelector('[name=phone]');
    input.value = phone;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (orderId && select('orderId').querySelector(`option[value="${orderId}"]`)) {
      select('orderId').value = String(orderId);
      settle();
    }
  }
}

// ---- bills ----------------------------------------------------------------
export async function bills() {
  const { invoices } = await api('/api/invoices');
  show(heading('Bills'), panel(null, searchable(
    [['Bill no'], ['Date'], ['Customer'], ['Total', 'num'], ['Due', 'num'], ['Status'], ['', 'num']], invoices,
    (i) => [sku(i.number), date(i.created_at), i.customer, rupees(i.total),
      i.cancelled_at ? '—' : rupees(i.total - i.paid),
      status(i.cancelled_at ? 'cancelled' : i.total > i.paid ? 'due' : 'paid'),
      action('Open', async () => invoiceView(await api(`/api/invoices/${i.id}`)))],
    'Search bill number or customer', 'No bills yet.')));
}

export function invoiceView(inv) {
  const lineAmount = (l) => rupees(l.amount);
  const sale = inv.kind === 'sale';
  const columns = sale
    ? [['Item', 'wrap'], ['Net weight', 'num'], ['Rate/g', 'num'], ['Metal', 'num'], ['Wastage + making', 'num'], ['Stone', 'num'], ['Amount', 'num']]
    : [['Service', 'wrap'], ['SAC'], ['Amount', 'num']];
  const stacked = (main, small) => el('div', {}, el('div', {}, main), el('small', { className: 'muted' }, small));
  const rows = inv.lines.map((l) => (sale
    ? [stacked([`${l.name} `, sku(l.tag)], [`HSN ${l.hsn} · ${purityLabel(l.purity)}`, l.huid && [' · HUID ', sku(l.huid)]]),
      stacked(grams(l.net_mg), `gross ${grams(l.gross_mg)}`), rupees(l.rate_paise), rupees(l.metal),
      rupees(l.wastage + l.making), rupees(l.stone), lineAmount(l)]
    : [l.name, l.hsn, lineAmount(l)]));
  const half = inv.tax_percent / 2;
  const reload = async () => invoiceView(await api(`/api/invoices/${inv.id}`));

  const pay = () => formDialog(`Receive payment for ${inv.number}`, [
    { name: 'amount', label: 'Amount ₹', type: 'number', required: true, value: inv.due / 100 },
    modeField(), { name: 'note', label: 'Reference' },
  ], 'Receive payment', async (data) => { await api(`/api/invoices/${inv.id}/payments`, data); await reload(); });
  const cancel = () => formDialog(`Cancel ${inv.number}`, [
    { name: 'reason', label: 'Reason', required: true, full: true },
  ], 'Cancel bill', async (data) => {
    await api(`/api/invoices/${inv.id}/cancel`, data);
    toast('Bill cancelled. Return any money received to the customer.');
    await reload();
  });
  const phone = inv.customer.phone.replace(/\D/g, '');
  const message = `${inv.shop.shop_name || 'Our shop'}: bill ${inv.number} for ${rupees(inv.total)}`
    + `${inv.due ? `, balance due ${rupees(inv.due)}` : ''}. Thank you.`;

  show(heading(inv.number,
    button('Print', () => window.print()),
    inv.due > 0 && button('Receive payment', pay, 'ghost'),
    phone.length >= 10 && el('a', { className: 'button ghost', target: '_blank', rel: 'noopener noreferrer',
      href: `https://wa.me/${phone.length === 10 ? '91' : ''}${phone}?text=${encodeURIComponent(message)}` }, 'Open in WhatsApp'),
    isAdmin() && !inv.cancelled_at && button('Cancel bill', cancel, 'danger'),
    button('Back to bills', bills, 'ghost')),
  el('article', { className: 'document' },
    inv.cancelled_at && el('p', { className: 'stamp' }, `Cancelled: ${inv.cancel_reason}`),
    letterhead(inv.shop, 'Tax invoice', inv.number, [when(inv.created_at), inv.branch]),
    el('div', { className: 'parties' },
      el('div', {}, el('h3', {}, inv.customer.name), el('p', {}, inv.customer.address), el('p', {}, inv.customer.phone),
        inv.customer.gstin && el('p', {}, `GSTIN ${inv.customer.gstin}`), inv.customer.pan && el('p', {}, `PAN ${inv.customer.pan}`)),
      el('div', {}, el('p', {}, `Billed by ${inv.billed_by}`))),
    table(columns, rows),
    totalsList([['Subtotal', inv.subtotal], inv.discount && ['Discount', -inv.discount], ['Taxable value', inv.taxable],
      ...(inv.inter_state ? [[`IGST ${inv.tax_percent}%`, inv.igst]] : [[`CGST ${half}%`, inv.cgst], [`SGST ${half}%`, inv.sgst]]),
      ['Round off', inv.round_off]], 'Total', inv.total),
    inv.oldGold.length > 0 && el('div', {}, el('h3', {}, 'Old gold received'),
      table([['Description'], ['Gross', 'num'], ['Net', 'num'], ['Purity', 'num'], ['Value', 'num']],
        inv.oldGold.map((g) => [g.description, grams(g.gross_mg), grams(g.net_mg), `${g.fineness_bp / 100}%`, rupees(g.value)]))),
    el('div', {}, el('h3', {}, 'Payments'), table([['Date'], ['Mode'], ['Reference'], ['Amount', 'num']],
      inv.payments.map((p) => [date(p.created_at), p.mode, p.note, rupees(p.amount)]), 'No payment received.')),
    !inv.cancelled_at && totalsList([['Received', inv.paid]], 'Balance due', inv.due),
    el('p', { className: 'muted' }, inv.shop.invoice_terms)));
}

// ---- estimates ------------------------------------------------------------
export async function estimates() {
  const { rows } = await api('/api/estimates');
  show(heading('Estimates', el('a', { className: 'button', href: '#bill' }, 'New estimate')),
    panel(null, searchable([['No.'], ['Date'], ['Customer'], ['Amount', 'num'], ['', 'num']], rows,
      (r) => [r.number, date(r.created_at), r.customer_name, rupees(r.total), action('Open', () => estimateView(r.id))],
      'Search estimates', 'No estimates yet. Build a bill and choose Save as estimate.')));
}
async function estimateView(id) {
  const e = await api(`/api/estimates/${id}`);
  show(heading(e.number, button('Print', () => window.print()), button('Back to estimates', estimates, 'ghost')),
    el('article', { className: 'document' },
      el('p', { className: 'stamp' }, 'Estimate only. This is not a tax invoice or a receipt.'),
      letterhead(e.shop, 'Estimate', e.number, [when(e.created_at), `Prices at rates of ${date(e.data.valid_on)}`]),
      el('h3', {}, e.customer_name),
      table([['Item', 'wrap'], ['Net', 'num'], ['Rate/g', 'num'], ['Amount', 'num']], e.data.lines.map((l) =>
        [`${l.name} [${l.tag}], ${purityLabel(l.purity)}`, grams(l.net_mg), rupees(l.rate_paise), rupees(l.amount)])),
      totalsList([['Taxable value', e.data.taxable], ['GST', e.data.cgst + e.data.sgst + e.data.igst]], 'Estimated total', e.data.total)));
}

// ---- customers ------------------------------------------------------------
const customerSpecs = (c = {}) => [
  { name: 'name', label: 'Name', required: true, value: c.name },
  { name: 'phone', label: 'Phone', value: c.phone },
  { name: 'address', label: 'Address', value: c.address, full: true },
  { name: 'pan', label: 'PAN', value: c.pan }, { name: 'gstin', label: 'GSTIN', value: c.gstin },
  { name: 'birthday', label: 'Birthday', type: 'date', value: c.birthday },
  { name: 'anniversary', label: 'Anniversary', type: 'date', value: c.anniversary },
  { name: 'notes', label: 'Notes', type: 'textarea', value: c.notes, full: true },
];
export async function customers() {
  const { customers: list } = await api('/api/customers');
  const add = () => formDialog('Add customer', customerSpecs(), 'Add customer', async (data) => {
    await api('/api/customers', data);
    await customers();
  });
  show(heading('Customers', button('Add customer', add)),
    panel(null, searchable([['Name'], ['Phone'], ['Bought', 'num'], ['Due', 'num'], ['', 'num']], list,
      (c) => [c.name, c.phone, rupees(c.bought), rupees(c.due), action('Open', () => customerView(c.id))],
      'Search name or phone', 'No customers yet. They are added when you bill them.')));
}
export async function customerView(id) {
  const data = await api(`/api/customers/${id}`);
  const c = data.customer;
  const edit = () => formDialog('Edit customer', customerSpecs(c), 'Save changes', async (input) => {
    await api(`/api/customers/${id}`, input);
    await customerView(id);
  });
  const valid = data.invoices.filter((i) => !i.cancelled_at);
  show(heading(c.name, button('Edit', edit), button('Back to customers', customers, 'ghost')),
    figures([['Phone', c.phone || 'Not given'], ['Bills', valid.length], ['Total bought', rupees(valid.reduce((s, i) => s + i.total, 0))]]),
    el('div', { className: 'two' },
      panel('Bills', table([['Bill no'], ['Date'], ['Total', 'num'], ['', 'num']], data.invoices.map((i) => [
        i.number, date(i.created_at), rupees(i.total), action('Open', async () => invoiceView(await api(`/api/invoices/${i.id}`)))]))),
      panel('Orders', table([['No.'], ['Design', 'wrap'], ['Due'], ['Status']],
        data.orders.map((o) => [o.number, o.description, date(o.due_date), status(o.status)]))),
      panel('Repairs', table([['No.'], ['Article', 'wrap'], ['Due'], ['Status']],
        data.repairs.map((r) => [r.number, r.article, date(r.due_date), status(r.status)]))),
      panel('Schemes and loans', table([['No.'], ['Amount', 'num'], ['Status']], [
        ...data.schemes.map((s) => [s.number, `${rupees(s.monthly)} × ${s.months}`, status(s.status)]),
        ...data.loans.map((l) => [l.number, rupees(l.outstanding), status(l.status)]),
      ]))));
}
