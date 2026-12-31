import { el, api, guard, go, state, show, rupees, when, isAdmin, purityLabel, PURITIES } from './ui.js';
import { icon } from './icons.js';
import { openPalette } from './palette.js';
import { authScreen } from './views/login.js';
import { dashboard } from './views/home.js';
import { newBill, bills, estimates, customers } from './views/sales.js';
import { stock, stockCheck, rates } from './views/stock.js';
import { orders, repairs, karigars, schemes, loans } from './views/services.js';
import { storeProducts, storeOrders } from './views/store.js';
import { bookings, coupons, onlineSchemes } from './views/bookings.js';
import { purchases, accounts, staff, reports, settings } from './views/office.js';

const $ = (id) => document.getElementById(id);
// [route, label, view, adminOnly]
const MENU = [
  ['Counter', [['home', 'Today', dashboard], ['bill', 'New bill', newBill], ['bills', 'Bills', bills],
    ['estimates', 'Estimates', estimates], ['customers', 'Customers', customers]]],
  ['Stock', [['stock', 'Items', stock], ['check', 'Stock check', stockCheck], ['rates', 'Metal rates', rates]]],
  ['Services', [['orders', 'Customer orders', orders], ['repairs', 'Repairs', repairs],
    ['karigars', 'Karigars', karigars], ['schemes', 'Savings schemes', schemes], ['loans', 'Gold loans', loans, true]]],
  ['Online store', [['store', 'Store products', storeProducts, true], ['weborders', 'Online orders', storeOrders, true],
    ['bookings', 'Bookings', bookings, true], ['coupons', 'Coupons', coupons, true], ['webschemes', 'Online savings', onlineSchemes, true]]],
  ['Back office', [['purchases', 'Purchases', purchases, true], ['accounts', 'Cash and bank', accounts, true],
    ['staff', 'Staff and payroll', staff, true], ['reports', 'Reports', reports, true],
    ['settings', 'Settings', settings, true]]],
];

export async function refreshRates() {
  const { rates: list } = await api('/api/rates');
  const bar = $('ratebar');

  // LEFT: today's date in long readable format
  const dateEl = el('span', { className: 'ratebar-date' },
    new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date()));

  // RIGHT: rates strip
  let ratesEl;
  if (list.length) {
    const chips = PURITIES.filter((p) => list.find((r) => r.purity === p))
      .map((p) => {
        const r = list.find((x) => x.purity === p);
        return el('span', { className: 'rate-chip' }, el('b', {}, purityLabel(p)), ` \u00A0${rupees(r.paise_per_gram)}/g`);
      });
    const latest = list.map((r) => r.created_at).sort().at(-1);
    const whenEl = latest ? el('span', { className: 'rate-when' }, `Saved ${when(latest)}`) : null;
    const editLink = el('a', { href: '#rates', className: 'rate-edit-link' }, icon('settings'), el('span', {}, 'Edit'));
    ratesEl = el('div', { className: 'ratebar-rates' }, ...chips, ...(whenEl ? [whenEl] : []), editLink);
  } else {
    const unsetPill = el('div', { className: 'rates-unset' },
      el('span', { className: 'rates-unset-dot' }),
      el('span', { className: 'rates-unset-text' }, "Today\u2019s metal rates not set"),
      el('a', { href: '#rates', className: 'rates-cta' }, isAdmin() ? 'Set rates \u2192' : 'Ask admin'));
    ratesEl = el('div', { className: 'ratebar-rates' }, unsetPill);
  }

  // $('menu') must remain the first child of #ratebar
  bar.replaceChildren($('menu'), dateEl, ratesEl);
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
    if (link.hash === `#${name}`) {
      link.setAttribute('aria-current', 'page');
      link.scrollIntoView({ block: 'nearest' }); // the menu can be longer than the window
    } else link.removeAttribute('aria-current');
  }
  show(el('div', { className: 'loading', role: 'status', 'aria-label': 'Loading' }, el('i'), el('i'), el('i')));
  window.scrollTo(0, 0);
  await entry[2]();
}

async function boot() {
  const session = await api('/api/session');
  state.user = session.user;
  $('shell').hidden = !state.user;
  if (!state.user) { authScreen({ setup: session.needsSetup, demoLogins: session.demoLogins, onSignedIn: boot }); return; }
  const shop = await api('/api/settings');
  $('shopname').textContent = shop.shop_name || 'Jewellery Billing';
  $('who').replaceChildren(el('b', {}, state.user.username), el('small', {}, state.user.role));
  $('avatar').textContent = state.user.username.slice(0, 1);

  // Build nav with visible group headings
  $('nav').replaceChildren(...MENU.flatMap(([group, items]) => [items.some(([, , , adminOnly]) => !adminOnly || isAdmin()) && el('h2', {}, group),
    ...items.filter(([, , , adminOnly]) => !adminOnly || isAdmin())
      .map(([key, label]) => el('a', {
        href: `#${key}`, title: label,
        // Opening a bill or customer keeps the same address, so a second click must redraw the list.
        onclick: (event) => {
          if (window.location.hash === `#${key}`) { event.preventDefault(); guard(render)(); }
        },
      }, icon(key), el('span', {}, label)))].filter(Boolean)));

  $('find').replaceChildren(icon('search'), el('span', {}, 'Search'), el('kbd', {}, 'Ctrl K'));

  // Logout: icon-only with tooltip
  const logoutBtn = $('logout');
  logoutBtn.title = 'Sign out';
  logoutBtn.setAttribute('aria-label', 'Sign out');
  logoutBtn.replaceChildren(icon('logout'));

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
