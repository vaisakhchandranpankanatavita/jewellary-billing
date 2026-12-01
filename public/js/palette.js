// Quick search (Ctrl K): jump to a screen, or find a piece, a customer or a bill.
import { el, api, guard, go, grams, rupees, date, purityLabel } from './ui.js';
import { icon } from './icons.js';
import { addToBill, customerView, invoiceView } from './views/sales.js';

export async function openPalette(screens) {
  if (document.querySelector('dialog.palette')) return;
  const input = el('input', { type: 'search', placeholder: 'Search screens, tags, customers or bill numbers',
    'aria-label': 'Quick search', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'palette-results', autocomplete: 'off' });
  const list = el('div', { id: 'palette-results', role: 'listbox', 'aria-label': 'Results' });
  const dialog = el('dialog', { className: 'palette', 'aria-label': 'Quick search' }, input, list,
    el('p', { className: 'palette-help' }, 'Arrow keys to move, Enter to open, Esc to close'));
  let results = [];
  let active = 0;
  let records = [];

  const entries = screens.map(([key, label]) => ({
    group: 'Screens', iconName: key, title: label, detail: '', run: () => go(key),
  }));

  function highlight() {
    [...list.querySelectorAll('[role=option]')].forEach((node, i) => {
      node.setAttribute('aria-selected', String(i === active));
      if (i === active) {
        node.scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', node.id);
      }
    });
  }
  function choose(entry) {
    dialog.close();
    guard(() => entry.run())();
  }
  function draw() {
    const term = input.value.trim().toLowerCase();
    const matches = (e) => `${e.title} ${e.detail}`.toLowerCase().includes(term);
    results = term ? [...entries.filter(matches).slice(0, 5), ...records.filter(matches).slice(0, 12)] : entries;
    active = 0;
    let group = '';
    list.replaceChildren(...results.flatMap((entry, i) => {
      const header = entry.group !== group ? el('p', { className: 'palette-group' }, entry.group) : null;
      group = entry.group;
      return [header, el('div', {
        role: 'option', id: `palette-option-${i}`, className: 'palette-option',
        onclick: () => choose(entry), onmousemove: () => { if (active !== i) { active = i; highlight(); } },
      }, icon(entry.iconName), el('span', {}, entry.title), el('small', {}, entry.detail))].filter(Boolean);
    }));
    if (!results.length) list.replaceChildren(el('p', { className: 'palette-group' }, 'Nothing matches that search.'));
    highlight();
  }

  input.addEventListener('input', draw);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      // A search box would otherwise use the first Escape just to clear its text.
      event.preventDefault();
      dialog.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) active = (active + (event.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length;
      highlight();
    } else if (event.key === 'Enter' && results[active]) {
      event.preventDefault();
      choose(results[active]);
    }
  });
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  document.body.append(dialog);
  dialog.showModal();
  draw();
  input.focus();

  const [{ items }, { customers }, { invoices }] = await Promise.all([
    api('/api/items'), api('/api/customers'), api('/api/invoices'),
  ]);
  records = [
    ...items.map((i) => ({ group: 'Pieces in stock (adds to bill)', iconName: 'stock', title: `${i.tag} ${i.name}`,
      detail: `${purityLabel(i.purity)}, ${grams(i.net_mg)}`, run: () => addToBill(i.id) })),
    ...customers.map((c) => ({ group: 'Customers', iconName: 'customers', title: c.name, detail: c.phone,
      run: () => customerView(c.id) })),
    ...invoices.map((v) => ({ group: 'Bills', iconName: 'bills', title: v.number,
      detail: `${v.customer}, ${rupees(v.total)}, ${date(v.created_at)}`,
      run: async () => invoiceView(await api(`/api/invoices/${v.id}`)) })),
  ];
  if (input.value.trim()) draw();
}
