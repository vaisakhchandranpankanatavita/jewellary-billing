// Shared building blocks. All page text goes through DOM nodes, so stored data can never run as HTML.
export const state = { user: null };
export const isAdmin = () => state.user?.role === 'admin';
export const PURITIES = ['24K', '22K', '18K', '14K', 'S999', 'S925'];
export const purityLabel = (p) => ({ S999: 'Silver 999', S925: 'Silver 925' }[p] ?? p);
export const MODES = ['Cash', 'Card', 'UPI', 'Bank transfer'];

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && key !== 'list') node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

// Tag numbers, HUIDs and bill numbers use the mono face so their characters line up.
export const sku = (text) => el('span', { className: 'sku' }, text);
export const rupees = (paise) => `${paise < 0 ? '−' : ''}₹${(Math.abs(paise) / 100)
  .toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const grams = (mg) => `${(mg / 1000).toFixed(3)} g`;
export const date = (value) => (value ? new Date(value.length === 10 ? `${value}T00:00:00` : value)
  .toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
export const when = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const daysAhead = (n) => new Date(Date.parse(today()) + n * 86400000).toISOString().slice(0, 10);

export async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.user) window.location.reload();
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

let toastTimer;
export function toast(message, error = false) {
  const node = document.getElementById('toast');
  node.textContent = message;
  node.className = error ? 'show error' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.className = ''; }, 5000);
}
export const guard = (work) => async (event) => {
  event?.preventDefault();
  try { await work(event); } catch (error) { toast(error.message, true); }
};

export const show = (...nodes) => document.getElementById('main')
  .replaceChildren(...nodes.flat().filter(Boolean));
export const values = (form) => Object.fromEntries(new FormData(form));

// Go to a screen. An intent of 'new' asks that screen to open its "new record" form.
export function go(route, intent) {
  state.intent = intent ?? null;
  if (window.location.hash === `#${route}`) window.dispatchEvent(new Event('hashchange'));
  else window.location.hash = route;
}
export function takeIntent() {
  const { intent } = state;
  state.intent = null;
  return intent;
}

export const emptyState = (title, hint, ...actionsList) => el('div', { className: 'empty-state' },
  el('b', {}, title), hint && el('p', { className: 'muted' }, hint), actionsList);

// A warning when the shop rates were not saved today.
export async function staleRates() {
  const { rates } = await api('/api/rates');
  const latest = rates.map((r) => r.created_at).sort().at(-1);
  const savedDay = latest && new Date(latest).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  if (savedDay === today()) return null;
  return el('div', { className: 'notice', role: 'status' },
    el('p', {}, latest ? `Metal rates were last saved on ${date(savedDay)}.`
      : 'No metal rates are saved yet. Set them before billing.'),
    el('a', { className: 'button ghost small', href: '#rates' }, isAdmin() ? 'Update rates' : 'View rates'));
}

export const button = (label, onclick, kind = '') =>
  el('button', { type: 'button', className: kind, onclick: guard(onclick) }, label);
export const action = (label, onclick) => button(label, onclick, 'ghost small');
export const heading = (title, ...actions) =>
  el('div', { className: 'page-head' }, el('h1', {}, title), el('div', { className: 'row' }, actions));
export const panel = (title, content, ...actions) => el('section', { className: 'panel' },
  title && el('header', {}, el('h2', {}, title), el('div', { className: 'row' }, actions)),
  el('div', { className: 'body' }, content));
export const figures = (entries) => el('div', { className: 'figures' },
  entries.filter(Boolean).map(([label, value, tone]) => el('div', { className: tone ?? '' },
    el('span', {}, label), el('b', {}, String(value)))));
export const status = (value) => el('span', {
  className: `tag is-${value}${['ready', 'open', 'active', 'paid'].includes(value) ? ' solid' : ''}${
    /cancel|overdue|absent/i.test(value) ? ' alert' : ''}`,
}, value.replace('_', ' '));

// Columns: ['Label'] or ['Label', 'num' | 'wrap'].
export function table(columns, rows, empty = 'Nothing here yet.') {
  if (!rows.length) return el('p', { className: 'empty' }, empty);
  const cls = (i) => columns[i][1] ?? '';
  return el('div', { className: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, columns.map(([label], i) => el('th', { className: cls(i) }, label)))),
    el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c, i) => el('td', { className: cls(i) }, c)))))));
}

// A table with a search box over the visible text of each row.
export function searchable(columns, records, toCells, placeholder, empty) {
  const holder = el('div');
  const input = el('input', { type: 'search', className: 'search', placeholder, 'aria-label': placeholder });
  const draw = () => {
    const term = input.value.trim().toLowerCase();
    const matches = records.filter((r) => Object.values(r).join(' ').toLowerCase().includes(term));
    holder.replaceChildren(table(columns, matches.map(toCells), term ? 'No matches.' : empty));
  };
  input.addEventListener('input', draw);
  draw();
  return [input, holder];
}

// Field spec: { name, label, type, options: [[value, text]], required, value, full, ...attributes }
export function field({ label, options, full, value, type, ...props }) {
  let control;
  if (options) control = el('select', props, options.map(([v, t]) => el('option', { value: v }, t)));
  else if (type === 'textarea') control = el('textarea', { rows: 2, ...props });
  else {
    control = el('input', { type: type ?? 'text', ...(type === 'number' ? { step: 'any', min: '0' } : {}), ...props });
  }
  if (value !== undefined && value !== null) control.value = String(value);
  return el('label', { className: full ? 'full' : '' }, el('span', {}, label), control);
}
export const fields = (specs) => el('div', { className: 'fields' }, specs.filter(Boolean).map(field));
export const modeField = (extra = {}) =>
  ({ name: 'mode', label: 'Payment mode', options: MODES.map((m) => [m, m]), ...extra });
export const purityField = (value = '22K') =>
  ({ name: 'purity', label: 'Purity', options: PURITIES.map((p) => [p, purityLabel(p)]), value });

// A modal form. It stays open and shows the reason if saving fails.
// `danger` is for a step that cannot be undone: a red button, with focus starting on the safe one.
export function formDialog(title, content, submitLabel, onSubmit, { danger = false, keep = 'Cancel' } = {}) {
  const error = el('p', { className: 'form-error', role: 'alert' });
  const submit = el('button', { className: danger ? 'danger' : '' }, submitLabel);
  const dialog = el('dialog');
  const form = el('form', {},
    el('header', {}, el('h2', {}, title), el('button', { type: 'button', className: 'ghost small', onclick: () => dialog.close() }, 'Close')),
    el('div', { className: 'body' }, Array.isArray(content) ? fields(content) : content, error),
    el('footer', {}, el('button', { type: 'button', className: 'ghost', autofocus: danger, onclick: () => dialog.close() }, keep), submit));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    error.textContent = '';
    try {
      await onSubmit(values(form));
      dialog.close();
    } catch (problem) {
      error.textContent = problem.message;
    } finally {
      submit.disabled = false;
    }
  });
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return form;
}

// Customer details; typing a known phone number fills in the rest.
export async function customerFields({ full = false } = {}) {
  const { customers } = await api('/api/customers');
  const id = `phones-${Math.random().toString(36).slice(2)}`;
  const box = fields([
    { name: 'phone', label: 'Phone', maxLength: 15, list: id, autocomplete: 'off', inputMode: 'tel' },
    { name: 'name', label: 'Customer name', required: true },
    { name: 'address', label: 'Address' },
    { name: 'pan', label: full ? 'PAN' : 'PAN (₹2 lakh and above)', maxLength: 10 },
    { name: 'gstin', label: 'GSTIN', maxLength: 15 },
  ]);
  box.append(el('datalist', { id }, customers.filter((c) => c.phone).map((c) => el('option', { value: c.phone }, c.name))));
  const input = (name) => box.querySelector(`[name=${name}]`);
  let known = null;
  const listeners = [];
  input('phone').addEventListener('input', () => {
    const match = customers.find((c) => c.phone && c.phone === input('phone').value.trim());
    if (match) for (const name of ['name', 'address', 'pan', 'gstin']) input(name).value = match[name];
    if (match?.id !== known?.id) {
      known = match ?? null;
      listeners.forEach((fn) => fn(known));
    }
  });
  return {
    node: box,
    read: () => Object.fromEntries(['phone', 'name', 'address', 'pan', 'gstin'].map((n) => [n, input(n).value])),
    onMatch: (fn) => listeners.push(fn),
  };
}

export const totalsList = (rows, grandLabel, grand) => el('dl', { className: 'totals' },
  rows.filter(Boolean).map(([label, value]) => el('div', {}, el('dt', {}, label), el('dd', {}, rupees(value)))),
  el('div', { className: 'grand' }, el('dt', {}, grandLabel), el('dd', {}, rupees(grand))));

export const letterhead = (shop, title, number, extra = []) => el('div', { className: 'letterhead' },
  el('div', {}, el('h1', {}, shop.shop_name || 'Jewellery Shop'), el('p', {}, shop.shop_address),
    el('p', {}, shop.shop_phone), shop.shop_gstin && el('p', {}, `GSTIN ${shop.shop_gstin}`)),
  el('div', {}, el('h2', {}, title), el('p', { className: 'figure' }, number), extra.map((t) => el('p', {}, t))));
