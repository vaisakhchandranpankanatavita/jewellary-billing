import {
  el, api, guard, show, heading, panel, figures, table, searchable, status, button, action, field, fields,
  formDialog, toast, purityField, purityLabel, PURITIES, rupees, grams, date, when, isAdmin,
  takeIntent, sku,
} from '../ui.js';
import { barcodeSvg } from '../barcode.js';
import { rateMessage } from './bookings.js';

const makingText = (i) => (i.making_type === 'percent' ? `${i.making_value / 100}%`
  : `${rupees(i.making_value)}${i.making_type === 'per_gram' ? '/g' : ''}`);

export async function stock(view = 'in_stock') {
  const admin = isAdmin();
  const [{ items }, { branches }, purchaseList] = await Promise.all([
    api(`/api/items?status=${view}`), api('/api/branches'), admin ? api('/api/purchases') : { rows: [] },
  ]);
  const selected = new Set();
  const filter = field({ label: 'Show', options: [['in_stock', 'In stock'], ['sold', 'Sold'], ['removed', 'Removed']],
    value: view, onchange: (e) => guard(() => stock(e.target.value))() });

  const addItem = () => formDialog('Add stock item', [
    { name: 'tag', label: 'Tag number', required: true, maxLength: 30 },
    { name: 'name', label: 'Item name', required: true },
    { name: 'category', label: 'Category', required: true, placeholder: 'Ring, chain, bangle' },
    purityField(),
    { name: 'huid', label: 'HUID (hallmark)', maxLength: 6 },
    { name: 'grossWeight', label: 'Gross weight g', type: 'number', required: true },
    { name: 'netWeight', label: 'Net metal weight g', type: 'number', required: true },
    { name: 'wastage', label: 'Wastage %', type: 'number' },
    { name: 'makingType', label: 'Making charge type', options: [['per_gram', '₹ per gram'], ['percent', '% of metal value'], ['flat', 'Fixed ₹']] },
    { name: 'makingValue', label: 'Making charge', type: 'number' },
    { name: 'stoneCharge', label: 'Stone charge ₹', type: 'number' },
    { name: 'stoneDetails', label: 'Stone details' },
    { name: 'cost', label: 'Cost ₹', type: 'number' },
    { name: 'source', label: 'Where it came from', options: [['opening', 'Opening stock'], ['purchase', 'Supplier purchase'], ['workshop', 'Our workshop']] },
    { name: 'purchaseId', label: 'Purchase bill (if from supplier)', options: [['', 'None'], ...purchaseList.rows.map((p) => [p.id, `${p.supplier}, ${p.bill_no}`])] },
    { name: 'branchId', label: 'Branch', options: branches.map((b) => [b.id, b.name]) },
  ], 'Add item', async (data) => {
    await api('/api/items', data);
    toast(`${data.tag} added to stock`);
    await stock();
  });

  const remove = (item) => formDialog(`Remove ${item.tag} from stock`, [
    { name: 'reason', label: 'Reason', required: true, full: true },
  ], 'Remove item', async (data) => { await api(`/api/items/${item.id}/remove`, data); await stock(view); });
  const move = (item) => formDialog(`Move ${item.tag}`, [
    { name: 'branchId', label: 'To branch', options: branches.map((b) => [b.id, b.name]), value: item.branch_id },
  ], 'Move item', async (data) => { await api(`/api/items/${item.id}/transfer`, data); await stock(view); });

  const printTags = () => {
    const chosen = items.filter((i) => selected.has(i.id));
    if (!chosen.length) throw new Error('Tick the items you want labels for');
    show(heading('Item labels', button('Print', () => window.print()), button('Back to stock', () => stock(view), 'ghost')),
      el('div', { className: 'labels' }, chosen.map((i) => el('div', { className: 'jewel-label' },
        el('b', {}, i.name), barcodeSvg(i.tag), el('div', {}, `${i.tag}  ${purityLabel(i.purity)}`),
        el('div', {}, `Gross ${grams(i.gross_mg)}  Net ${grams(i.net_mg)}`), i.huid && el('div', {}, `HUID ${i.huid}`)))));
  };

  const columns = [['', ''], ['Tag'], ['Item', 'wrap'], ['Purity'], ['Gross', 'num'], ['Net', 'num'], ['Wastage', 'num'],
    ['Making', 'num'], ['Stone', 'num'], ...(admin ? [['Cost', 'num']] : []), ['Branch'], [view === 'removed' ? 'Reason' : '', 'num']];
  const cells = (i) => [
    el('input', { type: 'checkbox', checked: selected.has(i.id), 'aria-label': `Select ${i.tag}`,
      onchange: (e) => (e.target.checked ? selected.add(i.id) : selected.delete(i.id)) }),
    sku(i.tag), `${i.name}, ${i.category}`, purityLabel(i.purity), grams(i.gross_mg), grams(i.net_mg),
    `${i.wastage_bp / 100}%`, makingText(i), rupees(i.stone_paise), ...(admin ? [rupees(i.cost_paise)] : []), i.branch,
    view === 'removed' ? i.removed_reason
      : admin && view === 'in_stock' ? el('div', { className: 'row' }, action('Move', () => move(i)), action('Remove', () => remove(i))) : '',
  ];

  show(heading('Items', button('Print labels', printTags, 'ghost'), admin && button('Add item', addItem)),
    figures([['Pieces', items.length], ['Gross weight', grams(items.reduce((s, i) => s + i.gross_mg, 0))],
      ['Net weight', grams(items.reduce((s, i) => s + i.net_mg, 0))],
      admin && ['Cost value', rupees(items.reduce((s, i) => s + i.cost_paise, 0))]]),
    panel(null, [el('div', { className: 'row' }, filter),
      searchable(columns, items, cells, 'Search tag, name, category or HUID', 'No items here.')].flat()));
  if (takeIntent() === 'new' && admin) await addItem();
}

export async function stockCheck() {
  const [{ rows }, { branches }] = await Promise.all([api('/api/stock-checks'), api('/api/branches')]);
  const start = () => formDialog('Start a stock check', [
    { name: 'branchId', label: 'Branch', options: branches.map((b) => [b.id, b.name]) },
  ], 'Start check', async (data) => checkView(await api('/api/stock-checks', data)));
  show(heading('Stock check', isAdmin() && button('Start stock check', start)),
    panel(null, table([['Started'], ['Branch'], ['Result'], ['', 'num']], rows.map((c) => [
      when(c.started_at), c.branch,
      c.closed_at ? `${c.found} of ${c.expected} found` : status('open'),
      action(c.closed_at ? 'View' : 'Continue', async () => checkView(await api(`/api/stock-checks/${c.id}`))),
    ]), 'No stock checks yet. Start one, then scan every tag in the showroom.')));
}
function checkView(check) {
  const scan = el('input', { className: 'search', placeholder: 'Scan or type a tag, then press Enter', 'aria-label': 'Scan tag' });
  const form = el('form', {}, scan);
  form.addEventListener('submit', guard(async () => {
    if (!scan.value.trim()) return;
    try {
      checkView(await api(`/api/stock-checks/${check.id}/scan`, { tag: scan.value }));
    } finally {
      scan.select();
    }
  }));
  const list = (items, empty) => table([['Tag'], ['Item']], items.map((i) => [sku(i.tag), i.name]), empty);
  show(heading(`Stock check, ${check.branch}`,
    !check.closed_at && isAdmin() && button('Finish check', async () => checkView(await api(`/api/stock-checks/${check.id}/close`, {}))),
    button('Back', stockCheck, 'ghost')),
  figures([['Scanned', check.scanned.length], [check.closed_at ? 'Missing' : 'Still to scan', check.pending.length]]),
  !check.closed_at && panel(null, form),
  el('div', { className: 'two' },
    panel(check.closed_at ? 'Missing items' : 'Still to scan', list(check.pending, 'Everything is accounted for.')),
    panel('Scanned', list(check.scanned, 'Nothing scanned yet.'))));
  if (!check.closed_at) scan.focus();
}

// Premium percentages are a per-browser convenience only.
const readPremium = (key) => { try { return localStorage.getItem(key) || '0'; } catch { return '0'; } };
const savePremium = (key, v) => { try { localStorage.setItem(key, v); } catch { /* optional */ } };

export async function rates() {
  const [{ rates: current }, history] = await Promise.all([api('/api/rates'), api('/api/rates/history')]);
  const saved = Object.fromEntries(current.map((r) => [r.purity, (r.paise_per_gram / 100).toFixed(2)]));
  let source = 'manual';
  const premiums = fields([
    { name: 'premium', label: 'Gold premium %', type: 'number', min: '-20', max: '50', value: readPremium('premium') },
    { name: 'silverPremium', label: 'Silver premium %', type: 'number', min: '-20', max: '50', value: readPremium('silverPremium') },
  ]);
  const note = el('p', { className: 'muted' }, 'Live prices are international spot prices, not your local shop rate. Add a premium for import duty and local margin, check the figures, then save.');
  const form = el('form', {}, fields(PURITIES.map((p) => ({
    name: p, label: `${purityLabel(p)}, ₹ per gram`, type: 'number', value: saved[p], readOnly: !isAdmin(),
    oninput: () => { source = 'manual'; },
  }))), isAdmin() && el('div', { className: 'row' }, el('button', {}, 'Save shop rates')));
  form.className = 'stack';
  const fetchLive = button('Fetch latest prices', async () => {
    fetchLive.disabled = true;
    try {
      const [premium, silverPremium] = ['premium', 'silverPremium'].map((n) => premiums.querySelector(`[name=${n}]`).value || 0);
      const live = await api(`/api/rates/live?${new URLSearchParams({ premium, silverPremium })}`);
      savePremium('premium', premium);
      savePremium('silverPremium', silverPremium);
      for (const p of PURITIES) form.elements[p].value = (live.rates[p] / 100).toFixed(2);
      source = `${live.source} +${live.premium}% / +${live.silverPremium}%`;
      note.textContent = `Fetched from ${live.source}, price time ${when(live.updatedAt)}. ${isAdmin() ? 'Not saved yet.' : 'An admin can save these as shop rates.'}`;
    } finally {
      fetchLive.disabled = false;
    }
  });
  form.addEventListener('submit', guard(async () => {
    await api('/api/rates', { source, rates: Object.fromEntries(new FormData(form)) });
    document.dispatchEvent(new Event('rates-changed'));
    toast('Shop rates saved. New bills use them.');
    await rates();
  }));
  show(heading('Metal rates', fetchLive), panel('Shop rates', [premiums, note, form]), isAdmin() && await rateMessage(rates),
    panel('Recent changes', table([['Saved'], ['Purity'], ['Per gram', 'num'], ['Source']],
      history.rows.map((r) => [when(r.created_at), purityLabel(r.purity), rupees(r.paise_per_gram), r.source]))));
}
