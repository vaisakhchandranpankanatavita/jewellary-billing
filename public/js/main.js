import { el, api, guard, go, state, show, field, values, rupees, when, isAdmin, purityLabel, PURITIES } from './ui.js';
import { icon } from './icons.js';
import { openPalette } from './palette.js';
import { dashboard } from './views/home.js';
import { newBill, bills, estimates, customers } from './views/sales.js';
import { stock, stockCheck, rates } from './views/stock.js';
import { orders, repairs, karigars, schemes, loans } from './views/services.js';
import { purchases, accounts, staff, reports, settings } from './views/office.js';

const $ = (id) => document.getElementById(id);
// [route, label, view, adminOnly]
const MENU = [
  ['Counter', [['home', 'Today', dashboard], ['bill', 'New bill', newBill], ['bills', 'Bills', bills],
    ['estimates', 'Estimates', estimates], ['customers', 'Customers', customers]]],
  ['Stock', [['stock', 'Items', stock], ['check', 'Stock check', stockCheck], ['rates', 'Metal rates', rates]]],
  ['Services', [['orders', 'Customer orders', orders], ['repairs', 'Repairs', repairs],
    ['karigars', 'Karigars', karigars], ['schemes', 'Savings schemes', schemes], ['loans', 'Gold loans', loans, true]]],
  ['Back office', [['purchases', 'Purchases', purchases, true], ['accounts', 'Cash and bank', accounts, true],
    ['staff', 'Staff and payroll', staff, true], ['reports', 'Reports', reports, true],
    ['settings', 'Settings', settings, true]]],
];

export async function refreshRates() {
  const { rates: list } = await api('/api/rates');
  const bar = $('ratebar');
  const byPurity = Object.fromEntries(list.map((r) => [r.purity, r]));
  const cell = (p, primary) => el('div', { className: primary ? 'rate primary' : 'rate' },
    el('span', {}, primary ? `${p} per g` : purityLabel(p)), el('b', {}, rupees(byPurity[p].paise_per_gram)));
  const primary = ['24K', '22K'].filter((p) => byPurity[p]).map((p) => cell(p, true));
  const others = PURITIES.filter((p) => byPurity[p] && !['24K', '22K'].includes(p)).map((p) => cell(p, false));
  const latest = list.map((r) => r.created_at).sort().at(-1);
  bar.replaceChildren($('menu'), ...(list.length
    ? [...primary, ...(others.length ? [el('i', { className: 'rate-sep' }), ...others] : [])]
    : [el('div', { className: 'rate' }, el('span', {}, 'Metal rates'),
      el('a', { href: '#rates' }, isAdmin() ? 'Set today’s rates' : 'Ask an admin to set rates'))]),
  ...(latest ? [el('span', { className: 'when' }, `Saved ${when(latest)}`)] : []));
}

const allowed = () => MENU.flatMap(([, items]) => items).filter(([, , , adminOnly]) => !adminOnly || isAdmin());
const search = () => guard(() => openPalette(allowed()))();

async function render() {
  if (!state.user) return;
  const name = window.location.hash.slice(1) || 'home';
  const entry = MENU.flatMap(([, items]) => items).find(([key, , , adminOnly]) => key === name && (!adminOnly || isAdmin()));
  if (!entry) { window.location.hash = 'home'; return; }
  document.querySelectorAll('dialog').forEach((d) => d.close());
  $('shell').classList.remove('menu-open');
  for (const link of $('nav').querySelectorAll('a')) {
    if (link.hash === `#${name}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  show(el('div', { className: 'loading', role: 'status', 'aria-label': 'Loading' }, el('i'), el('i'), el('i')));
  window.scrollTo(0, 0);
  await entry[2]();
}

function authScreen(setup, demoLogins = []) {
  const form = el('form', {},
    el('h1', {}, setup ? 'Create the admin login' : 'Sign in'),
    setup && el('p', { className: 'muted' }, 'This login manages stock, rates, accounts and other logins.'),
    field({ label: 'Username', name: 'username', required: true, autocomplete: 'username' }),
    field({ label: setup ? 'Password (8 characters or more)' : 'Password', name: 'password', type: 'password',
      required: true, minLength: setup ? 8 : 1, autocomplete: setup ? 'new-password' : 'current-password' }),
    el('button', { className: 'wide' }, setup ? 'Create login' : 'Sign in'));
  form.addEventListener('submit', guard(async () => {
    await api(setup ? '/api/setup' : '/api/login', values(form));
    await boot();
  }));
  if (demoLogins.length) {
    const use = (login) => {
      form.elements.username.value = login.username;
      form.elements.password.value = login.password;
      form.requestSubmit();
    };
    form.append(el('div', { className: 'demo' },
      el('h2', {}, 'Demo logins'),
      el('p', { className: 'muted' }, 'Sample data only. Choose one to sign in.'),
      demoLogins.map((login) => el('div', { className: 'demo-login' },
        el('div', {}, el('b', {}, login.label), el('p', { className: 'figure' }, `${login.username} / ${login.password}`)),
        el('button', { type: 'button', className: 'ghost small', onclick: () => use(login) }, 'Sign in')))));
  }
  $('auth').replaceChildren(el('div', { className: 'auth' }, form));
}

async function boot() {
  const session = await api('/api/session');
  state.user = session.user;
  $('shell').hidden = !state.user;
  if (!state.user) { authScreen(session.needsSetup, session.demoLogins); return; }
  $('auth').replaceChildren();
  const shop = await api('/api/settings');
  $('shopname').textContent = shop.shop_name || 'Jewellery Billing';
  $('who').replaceChildren(el('b', {}, state.user.username), el('small', {}, state.user.role));
  $('avatar').textContent = state.user.username.slice(0, 1);
  $('nav').replaceChildren(...MENU.flatMap(([group, items]) => [el('h2', {}, group),
    ...items.filter(([, , , adminOnly]) => !adminOnly || isAdmin())
      .map(([key, label]) => el('a', {
        href: `#${key}`, title: label,
        // Opening a bill or customer keeps the same address, so a second click must redraw the list.
        onclick: (event) => {
          if (window.location.hash === `#${key}`) { event.preventDefault(); guard(render)(); }
        },
      }, icon(key), el('span', {}, label)))]));
  $('find').replaceChildren(icon('search'), el('span', {}, 'Search'), el('kbd', {}, 'Ctrl K'));
  await refreshRates();
  await render();
}

$('menu').addEventListener('click', () => $('shell').classList.toggle('menu-open'));
$('find').addEventListener('click', search);
document.addEventListener('keydown', (event) => {
  if (!state.user || document.querySelector('dialog:not(.palette)[open]')) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    search();
  } else if (event.key === 'F2') {
    event.preventDefault();
    go('bill');
  } else if (event.key === 'F9') {
    const primary = document.querySelector('#main form.ticket button.cta');
    if (primary) { event.preventDefault(); if (!primary.disabled) primary.click(); }
  }
});
$('logout').addEventListener('click', guard(async () => {
  await api('/api/logout', {});
  state.user = null; // stop the open screen from reloading data after sign-out
  window.location.hash = '';
  window.location.reload();
}));
window.addEventListener('hashchange', guard(render));
document.addEventListener('rates-changed', guard(refreshRates));
guard(boot)();
