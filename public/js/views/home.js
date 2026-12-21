import { el, api, show, heading, panel, figures, table, status, rupees, grams, date, isAdmin, go, staleRates } from '../ui.js';
import { icon } from '../icons.js';
import { brilliant } from '../gem.js';

export async function dashboard() {
  const [data, rateNotice] = await Promise.all([api('/api/dashboard'), staleRates()]);
  const tasks = [
    ['bill', 'New bill', 'Press F2', () => go('bill')],
    ['repairs', 'Receive repair', 'Take in an article', () => go('repairs', 'new')],
    ['orders', 'New order', 'Custom piece with advance', () => go('orders', 'new')],
    ['schemes', 'Collect instalment', 'Savings schemes', () => go('schemes')],
    isAdmin() && ['stock', 'Add stock', 'Tag a new piece', () => go('stock', 'new')],
  ].filter(Boolean);
  const peak = Math.max(...data.trend.map((t) => t.total), 1);
  const bars = el('div', { className: 'bars' }, data.trend.map((t) => {
    const bar = el('div', { title: `${date(t.day)}: ${rupees(t.total)}` });
    bar.style.height = `${(t.total / peak) * 100}%`;
    return bar;
  }));
  const quiet = data.trend.every((t) => t.total === 0);
  const days = el('div', { className: 'bar-days' }, data.trend.map((t) => el('span', {}, t.day.slice(8))));
  const work = (rows, key) => table([['Work', 'wrap'], ['Due'], ['Status']],
    rows.map((r) => [el('div', {}, el('div', {}, r[key]), el('small', { className: 'muted' }, `${r.number}, ${r.customer}`)),
      date(r.due_date), status(r.status)]), 'Nothing pending.');
  const attention = [
    ...data.lowStock.map((s) => [`${s.category} stock is low`, `${s.pieces} left`, '#stock']),
    data.schemesDue && ['Scheme instalments not collected this month', String(data.schemesDue), '#schemes'],
    data.overdueLoans && ['Gold loans past their due date', String(data.overdueLoans), '#loans'],
    ...data.upcoming.map((u) => [`${u.kind}: ${u.name}`, u.in === 0 ? 'Today' : `In ${u.in} days`, '#customers']),
  ].filter(Boolean);

  const sales = el('b', { className: 'hero-value' }, rupees(data.todaySales));
  // The figure counts up once; people who ask for less motion see it at once.
  if (data.todaySales > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min((now - start) / 450, 1);
      sales.textContent = rupees(Math.round(data.todaySales * (1 - (1 - t) ** 3)));
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  show(
    heading('Today'),
    rateNotice,
    el('div', { className: 'tasks' }, tasks.map(([name, title, note, run]) => el('button', {
      type: 'button', className: 'task', onclick: run,
    }, icon(name), el('b', {}, title), el('span', {}, note)))),
    el('div', { className: 'overview' },
    el('section', { className: 'hero', 'aria-label': 'Sales' }, brilliant(),
      el('div', {}, el('p', { className: 'hero-label' }, 'Sales today'),
        sales,
        el('p', { className: 'hero-label' }, `${data.todayBills} ${data.todayBills === 1 ? 'bill' : 'bills'}`)),
      el('div', {}, el('p', { className: 'hero-label' }, 'Last 14 days'), bars, days,
        quiet && el('p', { className: 'hero-label hero-quiet' }, 'No sales in the last 14 days. Bars appear as you bill.'))),
    figures([
      ...data.stock.map((s) => [`${s.metal} in stock, ${s.pieces} ${s.pieces === 1 ? 'piece' : 'pieces'}`, grams(s.net),
        s.metal.toLowerCase()]),
      isAdmin() && ['Customer dues', rupees(data.customerDues), data.customerDues > 0 ? 'warn' : ''],
    ])),
    el('div', { className: 'two' },
      panel('Needs attention', table([['What'], ['', 'num']],
        attention.map(([what, detail, link]) => [el('a', { href: link }, what), detail]), 'Nothing needs attention.')),
      panel('Open customer orders', work(data.orders, 'description')),
      panel('Open repairs', work(data.repairs, 'article'))),
  );
}
