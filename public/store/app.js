// Online store. Design rules live in .ux-profile.md.
const $ = (id) => document.getElementById(id);
const app = $('app');
const state = { customer: null, cart: [], rates: [], shop: {} };

// ---- Helpers ----

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'That did not go through. Please try again.');
  return data;
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'className') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat(Infinity).filter((c) => c != null && c !== false && c !== 0));
  return node;
}

const ICON = {
  bag: '<path d="M5 8h14l1 12.5H4zM8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5"/>',
  heart: '<path d="M12 20.5 4.2 12.9a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="m9 6 9 6-9 6z"/>',
  rupee: '<path d="M7 5h10M7 9h10M14.5 19 7 12.5h3.5a4 4 0 0 0 0-7.5"/>',
  truck: '<path d="M3 6h11v10H3zM14 9h4l3 3.5V16h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  video: '<path d="M3 6.5h12v11H3zM15 10.5l6-3.5v10l-6-3.5"/>',
  saving: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
};
const icon = (name) => {
  const box = document.createElement('template');
  box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
  return box.content.firstChild;
};

// A brilliant-cut stone seen from above: table, star facets, kites and girdle. Drawn once, then copied.
const gem = (() => {
  const at = (radius, turn) => { const a = (turn * Math.PI) / 8; return `${(200 + 198 * radius * Math.cos(a)).toFixed(1)} ${(200 + 198 * radius * Math.sin(a)).toFixed(1)}`; };
  let lines = '';
  let facets = '';
  for (let i = 0; i < 16; i += 2) {
    const [table, next, star] = [at(0.52, i), at(0.52, i + 2), at(0.74, i + 1)];
    lines += `M${at(1, i)}L${star}L${table}L${next}L${star}L${at(1, i + 2)}M${star}L${at(1, i + 1)}`;
    facets += `<path class="facet" d="M${table}L${star}L${next}z"/>`;
  }
  const box = document.createElement('template');
  box.innerHTML = `<svg class="gem" viewBox="0 0 400 400" aria-hidden="true">${facets}<path class="cut" pathLength="1" d="${lines}"/><circle class="cut" pathLength="1" cx="200" cy="200" r="198"/></svg>`;
  return () => box.content.firstChild.cloneNode(true);
})();

// Four small cut stones, seen from the side, that rise slowly and evenly behind every page.
// Each is [left %, size px, seconds to cross, how far along it starts].
const drift = () => el('div', { className: 'drift', 'aria-hidden': 'true' }, ...[
  [7, 26, 96, .15], [91, 30, 110, .45], [38, 20, 120, .7], [66, 22, 104, .9],
].map(([left, size, time, from]) => {
  const box = document.createElement('template');
  box.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 3h12l4 6-10 12L2 9zM2 9h20M6 3l3 6 3-6 3 6 3-6M9 9l3 12 3-12"/></svg>';
  const stone = box.content.firstChild;
  for (const [name, value] of Object.entries({ '--left': `${left}%`, '--size': `${size}px`, '--time': `${time}s`, '--from': `${-time * from}s` })) stone.style.setProperty(name, value);
  return stone;
}));
document.body.prepend(drift());

// Where the stones catch the light in our own photographs, as [left %, top %].
// Any other photo has none. Smaller stones get a smaller flash.
const GLINT_SIZE = { 'diamond-pendant': .4, 'diamond-pendant-styled': .5, 'solitaire-ring-styled': .7, 'eternity-band': .6, 'tennis-bracelet': .55, 'emerald-drops': .7, 'emerald-drops-styled': .7, 'sapphire-halo-ring': .7, 'ruby-teardrop': .55 };
const GLINTS = {
  'solitaire-ring': [[45.3, 23.5], [51, 31], [36.5, 30], [41, 17]], 'solitaire-ring-styled': [[33, 53], [40, 54], [37, 61]],
  'diamond-pendant': [[50.5, 87]], 'diamond-pendant-styled': [[34.5, 65.5]],
  'sapphire-halo-ring': [[46.3, 42.5], [54.3, 31], [40.3, 24], [31.8, 35]],
  'emerald-drops': [[43.5, 66.8], [25.5, 66.8], [72, 65], [61.8, 81]], 'emerald-drops-styled': [[38, 48.3], [31.5, 52], [51.5, 65.5], [56.3, 59.5]],
  'ruby-teardrop': [[56.8, 62], [43, 62]], 'eternity-band': [[28.5, 67.8], [29, 48], [52, 84.8], [60.3, 18]], 'tennis-bracelet': [[63.7, 64], [21.8, 54.3], [88, 53.5]],
};
// Uneven timing, size and brightness, so no two stones flash together: [seconds, share of the cycle to start at, size %, brightness].
const FLASHES = [[6.1, .2, 19, 1], [8.3, .65, 14, .85], [7.2, .9, 16, .95], [9.7, .4, 13, .8]];
function sparkle(url) {
  const name = url.split('/').pop().replace('.jpg', '');
  const spots = GLINTS[name];
  if (!spots) return null;
  const shift = Math.random();
  return el('div', { className: 'sparkle', 'aria-hidden': 'true' }, el('div', {}, ...spots.map(([left, top], i) => {
    const [time, from, size, light] = FLASHES[i];
    const flash = el('i');
    for (const [prop, value] of Object.entries({ left: `${left}%`, top: `${top}%`, width: `${size * (GLINT_SIZE[name] ?? 1)}%`, '--time': `${time}s`, '--from': `${-time * ((from + shift) % 1)}s`, '--light': light })) flash.style.setProperty(prop, value);
    return flash;
  })));
}

const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const dateStr = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const sentence = (s) => { const t = String(s ?? '').replaceAll('_', ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const grams = (p) => `${Number(p.net_weight).toFixed(2)} g`;
const purityLine = (p) => `${p.purity} ${p.metal && p.metal !== 'diamond' ? p.metal : 'gold'}, ${grams(p)}`;
const status = (s) => el('span', { className: `status status-${s}` }, sentence(s));
const link = (href, text) => el('a', { href, className: 'link' }, text);
const button = (text, onclick, className = 'btn') => el('button', { type: 'button', className, onclick }, text);
const pageHead = (title, intro) => el('header', { className: 'page-head' }, gem(), el('h1', {}, title), intro && el('p', {}, intro));
const page = (...children) => app.replaceChildren(el('div', { className: 'page' }, ...children));

// Runs a click's request once, and says so if it fails.
async function run(btn, task) {
  btn.disabled = true;
  try { return await task(); } catch (e) { toast(e.message); } finally { btn.disabled = false; }
}

function toast(message, action) {
  document.querySelector('.toast')?.remove();
  const node = el('div', { className: 'toast', role: 'status' }, el('span', {}, message),
    action && button(action.label, () => { node.remove(); action.run(); }, 'link'));
  document.body.append(node);
  setTimeout(() => node.remove(), 7000);
}

// A labelled field. Checks on blur, and clears the message as soon as it is edited.
let fieldId = 0;
function field(label, props = {}, { hint, check } = {}) {
  const id = `f${++fieldId}`;
  const input = el('input', { id, type: 'text', ...props, 'aria-describedby': `${id}-e ${id}-h` });
  const error = el('p', { className: 'error', id: `${id}-e` });
  const help = el('small', { id: `${id}-h` }, hint);
  const node = el('div', { className: 'field' }, el('label', { htmlFor: id }, label), input, help, error);
  const setError = (message) => {
    error.textContent = message || '';
    if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  };
  const validate = () => { const m = check?.(input.value.trim()); setError(m); return !m; };
  input.addEventListener('blur', () => { if (input.value.trim()) validate(); });
  input.addEventListener('input', () => setError(''));
  return { node, input, help, validate, setError, get value() { return input.value.trim(); } };
}
// Every field is checked, then focus goes to the first that needs attention.
function allValid(fields) {
  const wrong = fields.filter((f) => !f.validate());
  wrong[0]?.input.focus();
  return !wrong.length;
}
const required = (message) => (v) => (v ? '' : message);
const isPhone = (v) => (/^\+?\d{10,13}$/.test(v.replace(/\s/g, '')) ? '' : 'Enter a 10-digit mobile number');
const isPincode = (v) => (/^\d{6}$/.test(v) ? '' : 'Enter a 6-digit pincode');

// ---- Shell ----

for (const dialog of [$('menu'), $('search')]) {
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || e.target.closest('[data-close], a')) dialog.close();
  });
}
$('menu-btn').addEventListener('click', () => $('menu').showModal());
$('search-btn').addEventListener('click', () => { $('search').showModal(); $('search-input').focus(); });
document.querySelector('.skip-link').addEventListener('click', (e) => { e.preventDefault(); app.focus(); });

const lessMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let still = lessMotion || localStorage.getItem('still') === '1';
function showMotion() {
  document.documentElement.toggleAttribute('data-still', still);
  const film = app.querySelector('.hero video');
  if (film && still) film.pause(); else film?.play().catch(() => {});
  const label = still ? 'Play motion' : 'Pause motion';
  $('motion-btn').textContent = label;
  const toggle = app.querySelector('.film-toggle');
  toggle?.replaceChildren(icon(still ? 'play' : 'pause'));
  toggle?.setAttribute('aria-label', label);
}
function switchMotion() {
  still = !still;
  localStorage.setItem('still', still ? '1' : '');
  showMotion();
}
$('motion-btn').addEventListener('click', switchMotion);
showMotion();

let searchRun = 0;
$('search-input').addEventListener('input', async () => {
  const q = $('search-input').value.trim().toLowerCase();
  const turn = ++searchRun;
  const results = $('search-results');
  if (q.length < 2) { results.replaceChildren(); return; }
  const { products } = await api('/api/sf/products').catch(() => ({ products: [] }));
  if (turn !== searchRun) return;
  // Each word typed must start a word in the piece, so "ring" does not bring up earrings.
  const wanted = q.split(/\s+/);
  const matches = products.filter((p) => {
    const words = `${p.name} ${p.purity} ${p.metal} ${p.occasion}`.toLowerCase().split(/\s+/);
    return wanted.every((w) => words.some((x) => x.startsWith(w)));
  }).slice(0, 6);
  results.replaceChildren(...(matches.length
    ? matches.map((p) => el('a', { href: `#/product/${p.slug}`, className: 'search-result' },
      el('img', { src: imageFor(p), alt: '' }),
      el('span', {}, el('b', {}, p.name), el('span', { className: 'quiet' }, purityLine(p))),
      el('span', { className: 'num' }, rupees(p.pricing.total_price))))
    : [el('p', {}, `Nothing matches "${q}" yet. Try a type of piece, such as ring, or a purity, such as 22K.`)]));
});

async function boot() {
  state.shop = await api('/api/sf/shop').catch(() => ({}));
  state.shop.shop_name ||= 'Aurvella Jewels'; // a placeholder until the shop saves its own name
  $('brand-name').textContent = state.shop.shop_name;
  $('footer-brand').textContent = state.shop.shop_name;
  const reach = [state.shop.shop_address, state.shop.shop_phone].filter(Boolean).join('\n');
  $('footer-address').textContent = reach || 'Book a time and we will show you around.';
  $('footer-name').textContent = state.shop.shop_name;
  state.customer = (await api('/api/sf/me').catch(() => ({}))).customer ?? null;
  await Promise.all([refreshRates(), refreshCart()]);
  route();
}

async function refreshRates() {
  state.rates = (await api('/api/sf/rates').catch(() => ({ rates: [] }))).rates;
  const gold22 = state.rates.find((r) => r.purity === '22K');
  if (gold22) {
    $('rate-ticker').textContent = `22K today ${rupees(gold22.paise_per_gram)}/g`;
    $('rate-ticker').hidden = false;
  }
}

async function refreshCart() {
  state.cart = (await api('/api/sf/cart').catch(() => ({ items: [] }))).items;
  const count = state.cart.reduce((s, i) => s + i.quantity, 0);
  if (!still && !lessMotion && count > Number($('cart-count').textContent)) $('cart-count').animate([{ scale: 1.6 }, { scale: 1 }], { duration: 500, easing: 'cubic-bezier(.16, 1, .3, 1)' });
  $('cart-count').textContent = count;
  $('cart-count').hidden = count === 0;
  $('cart-link').setAttribute('aria-label', count ? `Cart, ${count} ${count === 1 ? 'piece' : 'pieces'}` : 'Cart');
}

const PAGES = {
  collections: ['Collection', renderCollection], product: ['Jewellery', renderProduct], rates: ["Today’s rates", renderRates],
  cart: ['Your cart', renderCart], checkout: ['Checkout', renderCheckout], wishlist: ['Saved pieces', renderWishlist],
  account: ['Your account', renderAccount], schemes: ['Gold savings scheme', renderSchemes], appointment: ['Book a visit', renderAppointment],
};
const setTitle = (title) => { document.title = [title, state.shop.shop_name || 'Jewellery store'].filter(Boolean).join(' | '); };

async function route() {
  const [hash, query] = window.location.hash.split('?');
  const [section, sub] = hash.slice(1).split('/').filter(Boolean);
  const [title, render] = PAGES[section] ?? [null, renderHome];
  setTitle(title);
  document.querySelectorAll('#main-nav a, .cat-bar a').forEach((a) => {
    if (a.getAttribute('href') === hash) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  try {
    await render(sub, new URLSearchParams(query));
    reveal();
  } catch {
    page(empty('This page did not load', 'Check your connection, then try again.', button('Try again', route)));
  }
}
$('footer-year').textContent = new Date().getFullYear();
$('to-top').addEventListener('click', () => window.scrollTo({ top: 0 }));

// ---- Movement ----

// The footer lies under water. It loads only when someone gets near it, and holds still during payment.
new IntersectionObserver(([{ isIntersecting }], watch) => {
  if (!isIntersecting) return;
  watch.disconnect();
  import('/store/water.js').then(({ water }) => water($('site-footer'), '/store/media/products/emerald-drops-styled.jpg', () => still || !!document.querySelector('.split')))
    .catch(() => {}); // the photograph is already there
}, { rootMargin: '600px' }).observe($('site-footer'));

// Text rises and photographs open as they are scrolled to, once each. The styles hold every
// piece at its first frame until it gets "in"; without them, or with less motion, it is simply there.
const RISE = '.section.tight > h2, .shelf-head, .filter-set, .assurances li, .ledger-layout > *, .scene-copy > *, .rate-strip .section > *, .toolbar, .product-info > *, .rates-table > div, .cart-item, .summary, .empty';
const UNVEIL = '.product-card, .categories li, .banner';
const seen = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    target.classList.add('in');
    if (target.matches('.ledger-layout > :last-child')) countUp(target.querySelector('.ledger-total'));
  }
}, { rootMargin: '0px 0px -8% 0px' });
function reveal() {
  if (still || lessMotion) return;
  for (const [kind, which] of [['rise', RISE], ['unveil', UNVEIL]]) {
    for (const node of app.querySelectorAll(which)) {
      if (node.classList.contains(kind)) continue;
      node.classList.add(kind);
      node.style.setProperty('--i', [...node.parentElement.children].indexOf(node) % 5);
      seen.observe(node);
    }
  }
}
function countUp(node) {
  const text = node.textContent;
  const total = Number(text.replace(/\D/g, '')) * 100;
  const start = performance.now();
  const step = (now) => {
    const t = Math.min((now - start) / 1400, 1);
    node.textContent = t < 1 ? rupees(total * (1 - (1 - t) ** 4)) : text;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
document.querySelectorAll('#main-nav a, .menu-more a').forEach((a, i) => a.style.setProperty('--i', i));

// The photo of the piece that was chosen grows into the photo on its own page.
let chosen = null;
app.addEventListener('click', (e) => {
  const card = e.target.closest('.product-card h3 a')?.closest('.product-card');
  if (!card) return;
  if (chosen) chosen.style.viewTransitionName = '';
  chosen = card.querySelector('.product-card-img');
  chosen.style.viewTransitionName = 'piece';
});
window.addEventListener('hashchange', () => {
  document.querySelector('.toast')?.remove();
  const go = () => { window.scrollTo({ top: 0, behavior: 'instant' }); return route(); };
  if (still || lessMotion || !document.startViewTransition) { go(); return; }
  // A slow connection shows the loading shapes after half a second instead of holding the old page.
  const change = document.startViewTransition(() => Promise.race([go(), new Promise((done) => { setTimeout(done, 500); })]));
  change.ready.catch(() => {}); // the browser skips the effect when the tab is hidden
});


const empty = (title, text, ...actions) => el('div', { className: 'empty' }, el('h2', {}, title), text && el('p', {}, text), ...actions);
const skeletons = () => el('div', { className: 'product-grid', 'aria-hidden': 'true' }, ...Array.from({ length: 4 }, () => el('div', { className: 'skeleton' })));

// ---- Pieces ----

// Drawings stand in until a photograph is added.
function artFor(p) {
  const n = (p.name || '').toLowerCase();
  const kind = /earring|stud|jhumka|jhumki/.test(n) ? 'earring'
    : /necklace|haram|mala|choker/.test(n) ? 'necklace'
    : /bangle|kada|bracelet/.test(n) ? 'bangle'
    : /ring|band|solitaire/.test(n) ? 'ring'
    : /chain/.test(n) ? 'chain' : 'pendant';
  return `/store/img/products/${kind}.svg`;
}
const imageFor = (p) => p.media?.find((m) => m.kind === 'image')?.url || artFor(p);

async function addToCart(p) {
  await api('/api/sf/cart', { productId: p.id });
  await refreshCart();
  toast(`${p.name} is in your cart`, { label: 'View cart', run: () => { window.location.hash = '#/cart'; } });
}

function productCard(p, action) {
  const second = p.media?.[1]?.url;
  const { label, name, run: act } = action ?? { label: `Add ${p.name} to cart`, name: 'bag', run: () => addToCart(p) };
  const btn = el('button', { type: 'button', className: 'card-action', 'aria-label': label, title: label, onclick: () => run(btn, act) }, icon(name));
  return el('article', { className: 'product-card' },
    el('div', { className: 'product-card-img' },
      el('img', { src: imageFor(p), alt: '', loading: 'lazy' }),
      second && el('img', { src: second, alt: '', className: 'img-alt', loading: 'lazy' }), sparkle(imageFor(p))),
    el('div', { className: 'product-card-body' },
      el('h3', {}, el('a', { href: `#/product/${p.slug}` }, p.name)),
      el('p', { className: 'quiet' }, purityLine(p)),
      el('p', { className: 'product-card-price' }, rupees(p.pricing.total_price))),
    btn);
}

// Every rupee of one piece: a bar in proportion, then the working for each part.
function ledger(p) {
  const pr = p.pricing;
  const making = p.making_type === 'per_gram' ? `${rupees(p.making_value * 100)} a gram`
    : p.making_type === 'percent' ? `${p.making_value}% of the metal value` : 'Fixed for this piece';
  const parts = [
    ['Metal', `${grams(p)} at ${rupees(pr.rate_per_gram)} a gram`, pr.metal],
    ['Making', making, pr.making],
    pr.stone && ['Stones', 'Set in this piece', pr.stone],
    ['GST', '3% on everything above', pr.gst],
  ].filter(Boolean);
  return [
    el('div', { className: 'ledger-bar', 'aria-hidden': 'true' }, ...parts.map(([, , amount]) => el('i', { style: { flexGrow: String(amount), flexBasis: '0' } }))),
    el('dl', { className: 'ledger-rows' },
      ...parts.map(([name, how, amount]) => el('div', {}, el('dt', {}, name, el('small', {}, how)), el('dd', {}, rupees(amount)))),
      el('div', { className: 'total' }, el('dt', {}, 'You pay'), el('dd', {}, rupees(pr.total_price)))),
  ];
}

// ---- Home ----

const photo = (src, alt = '', eager) => el('img', { src: `/store/media/${src}.jpg`, alt, loading: eager ? undefined : 'lazy' });
const count = (n) => `${n} ${n === 1 ? 'piece' : 'pieces'}`;

// A picture with a heading and a way in. The text sits on a dark fade so it reads on any photo.
const banner = (className, href, src, title, text, action, eager) => el('a', { href, className: `banner ${className}` },
  photo(src, '', eager), sparkle(src),
  el('div', {}, el('h2', {}, title), text && el('p', {}, text), el('span', { className: 'banner-cta' }, action)));

function hero() {
  return el('section', { className: 'hero' },
    el('div', { className: 'hero-main' },
      el('video', { src: '/store/media/hero.mp4', poster: '/store/media/hero-poster.jpg', muted: true, loop: true, playsInline: true, 'aria-hidden': 'true' }),
      el('div', { className: 'hero-copy' },
        el('h1', {}, el('span', { className: 'line' }, el('span', {}, 'Gold at ')), el('span', { className: 'line' }, el('span', {}, 'today’s rate'))),
        el('p', {}, 'Gold and diamond jewellery, with the metal, making, stones and GST shown for every piece.'),
        el('div', { className: 'hero-actions' },
          el('a', { href: '#/collections/gold', className: 'btn light on-film' }, 'Shop gold'),
          el('a', { href: '#/collections/diamond', className: 'btn ghost on-film' }, 'Shop diamonds'))),
      el('button', { type: 'button', className: 'film-toggle', onclick: switchMotion })),
    banner('hero-side', '#/collections/bridal', 'products/emerald-drops-styled', 'The bridal edit', null, 'Shop bridal', true),
    banner('hero-side', '#/collections/daily-wear', 'products/pearl-hoops-styled', 'Everyday gold', null, 'Shop daily wear', true));
}

// Buttons that swap what is shown beneath them. The first one named opens.
function choices(sets, className, show, first = 0) {
  const tabs = sets.map((set) => button(set[0], () => pick(set), className));
  const pick = (set) => { tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(sets[i] === set))); show(set); reveal(); };
  pick(sets[first]);
  return tabs;
}

function shelf(products) {
  const grid = el('div', { className: 'product-grid' });
  const sets = [['New arrivals', [...products].sort((a, b) => b.id - a.id)], ['Featured', products.filter((p) => p.featured)]].filter(([, list]) => list.length);
  const tabs = choices(sets, 'tab', ([, list]) => grid.replaceChildren(...list.slice(0, 8).map((p) => productCard(p))));
  return el('section', { className: 'section shelf' },
    el('div', { className: 'shelf-head' }, el('h2', {}, 'From the showcase'), el('div', { className: 'tabs' }, ...tabs)), grid);
}

function ledgerBand(products) {
  // The clearest example has stones as well as metal and making.
  const p = products.find((x) => x.featured && x.pricing.stone && x.pricing.metal) ?? products.find((x) => x.pricing.metal);
  if (!p) return null;
  return el('section', { className: 'ledger-band' }, el('div', { className: 'section ledger-layout' },
    el('div', { className: 'ledger-piece' },
      el('h2', {}, 'See where every rupee goes'),
      el('p', {}, 'Gold moves daily, so our prices do too. Each piece is worked out from today’s rate, and you see the working before you buy.'),
      el('figure', {}, el('img', { src: imageFor(p), alt: '', loading: 'lazy' }), sparkle(imageFor(p))),
      link(`#/product/${p.slug}`, `View the ${p.name}`)),
    el('div', {}, el('p', { className: 'ledger-total' }, rupees(p.pricing.total_price)), ...ledger(p))));
}

// What the shop does for every order. Each line is true of the site as it works today.
function assurances() {
  const items = [
    ['rupee', 'Price shown in full', 'Metal, making, stones and GST', '#/rates'],
    ['truck', 'Free insured delivery', 'Over ₹10,000 before GST', '#/collections/all'],
    ['video', 'Video call or visit', 'See it before you decide', '#/appointment'],
    ['saving', 'Monthly savings', 'From ₹500, up to 11 months', '#/schemes'],
  ];
  return el('ul', { className: 'assurances' }, ...items.map(([glyph, title, text, href]) =>
    el('li', {}, el('a', { href }, icon(glyph), el('span', {}, el('b', {}, title), text)))));
}

const TILES = {
  gold: 'bangles', diamond: 'products/solitaire-ring-styled', bridal: 'products/emerald-drops-styled',
  'daily-wear': 'rings', kids: 'products/pearl-hoops-styled', temple: 'products/bangle-set', men: 'products/eternity-band',
};
function categories(collections) {
  const filled = collections.filter((c) => c.pieces.length);
  if (!filled.length) return null;
  return el('section', { className: 'section tight' }, el('h2', {}, 'Shop by collection'),
    el('ul', { className: 'categories' }, ...filled.map((c) => el('li', {}, el('a', { href: `#/collections/${c.slug}` },
      el('div', { className: 'frame' }, photo(TILES[c.slug] ?? 'pendant'), sparkle(TILES[c.slug] ?? '')),
      el('span', {}, el('b', {}, c.name), count(c.pieces.length)))))));
}

// A row that scrolls sideways by touch, trackpad, keyboard or the two buttons.
function rail(label, cards) {
  const track = el('div', { className: 'rail', tabIndex: 0, role: 'group', 'aria-label': label }, ...cards);
  const step = (way) => () => track.scrollBy({ left: way * track.clientWidth * 0.8 });
  const back = el('button', { type: 'button', className: 'rail-btn', 'aria-label': 'Show earlier pieces', onclick: step(-1) }, icon('left'));
  const next = el('button', { type: 'button', className: 'rail-btn', 'aria-label': 'Show more pieces', onclick: step(1) }, icon('right'));
  const sync = () => {
    const end = track.scrollWidth - track.clientWidth;
    back.disabled = track.scrollLeft <= 1;
    next.disabled = track.scrollLeft >= end - 1;
    back.parentElement.hidden = end <= 1;
  };
  track.addEventListener('scroll', sync, { passive: true });
  const box = el('div', { className: 'rail-box' }, el('div', { className: 'rail-controls' }, back, next), track);
  new ResizeObserver(sync).observe(track);
  return box;
}

// Price bands, shared by the home page and the filters on a collection.
const BANDS = [
  ['under-50000', 'Under ₹50,000', (v) => v < 5000000],
  ['50000-150000', '₹50,000 to ₹1,50,000', (v) => v >= 5000000 && v <= 15000000],
  ['above-150000', 'Above ₹1,50,000', (v) => v > 15000000],
];
const bandOf = (p) => BANDS.find(([, , fits]) => fits(p.pricing.total_price))[0];
function budget(products) {
  const bands = BANDS.map(([key, label]) => [label, products.filter((p) => bandOf(p) === key).sort((a, b) => a.pricing.total_price - b.pricing.total_price)])
    .filter(([, list]) => list.length);
  const holder = el('div');
  // Open on the fullest range, so the row never starts with a single piece.
  const fullest = bands.indexOf(bands.reduce((a, b) => (b[1].length > a[1].length ? b : a)));
  const tabs = choices(bands, 'chip', ([label, list]) => holder.replaceChildren(rail(label, list.map((p) => productCard(p)))), fullest);
  return el('section', { className: 'section tight' }, el('h2', {}, 'Shop by budget'),
    el('div', { className: 'filter-set' }, ...tabs), holder);
}

function rateStrip() {
  const rows = ['24K', '22K', '18K', '14K'].map((p) => state.rates.find((r) => r.purity === p)).filter(Boolean);
  if (!rows.length) return null;
  return el('section', { className: 'rate-strip' }, gem(), el('div', { className: 'section' },
    el('h2', {}, 'Today’s gold rate'),
    el('dl', {}, ...rows.map((r) => el('div', {}, el('dt', {}, `${r.purity} a gram`), el('dd', {}, rupees(r.paise_per_gram))))),
    link('#/rates', 'See all rates')));
}

const TYPES = [
  ['Rings', /\b(ring|band)\b/i], ['Earrings', /\b(earrings?|studs|hoops|drops)\b/i],
  ['Necklaces', /\b(necklace|pendant|chain)\b/i], ['Bangles and bracelets', /\b(bangles?|bracelet)\b/i],
];
// Every piece on the home page, narrowed by the kind of piece.
function everyPiece(products) {
  const kinds = [['All pieces', products], ...TYPES.map(([label, word]) => [label, products.filter((p) => word.test(p.name))])]
    .filter(([, list]) => list.length);
  const grid = el('div', { className: 'product-grid' });
  const tabs = choices(kinds, 'chip', ([, list]) => grid.replaceChildren(...list.map((p) => productCard(p))));
  return el('section', { className: 'section tight' }, el('h2', {}, 'Find your piece'),
    el('div', { className: 'filter-set' }, ...tabs), grid);
}

// A full-width photograph that drifts a little slower than the page.
const scene = (src, title, text, href, action, side = '') => el('section', { className: `scene ${side}` },
  photo(src),
  el('div', { className: 'scene-copy' }, el('h2', {}, title), el('p', {}, text),
    el('a', { href, className: 'btn light on-film' }, action)));

async function renderHome() {
  if (!app.querySelector('.hero')) { app.replaceChildren(hero()); showMotion(); }
  const [{ collections }, { products }] = await Promise.all([api('/api/sf/collections'), api('/api/sf/products')]);
  const withPieces = products.length ? await Promise.all(collections.map(async (c) => (
    { ...c, pieces: (await api(`/api/sf/products?collection=${encodeURIComponent(c.slug)}`)).products }))) : [];
  while (app.lastChild !== app.querySelector('.hero')) app.lastChild.remove();
  app.append(...[
    assurances(),
    categories(withPieces),
    products.length ? shelf(products) : null,
    el('div', { className: 'duo' },
      banner('', '#/collections/diamond', 'products/diamond-pendant-styled', 'Diamonds, set in gold', 'Rings, pendants and drops.', 'Shop diamonds'),
      banner('', '#/collections/gold', 'products/bangle-set', 'Bangles to stack', '22K and 18K gold.', 'Shop gold')),
    products.length ? budget(products) : null,
    scene('try-on', 'Try it on first', 'Come to the showroom, or see a piece on a video call.', '#/appointment', 'Book a visit', 'person'),
    products.length ? everyPiece(products) : null,
    rateStrip(),
    ledgerBand(products),
    scene('bangles', 'Save a little each month', 'From ₹500 a month, for up to 11 months, towards your next piece.', '#/schemes', 'Start saving', 'end'),
  ].filter(Boolean));
  showMotion();
}

// ---- Collection ----

async function renderCollection(slug = 'all', query = new URLSearchParams()) {
  const all = slug === 'all';
  page(el('div', { className: 'page-head' }, el('h1', {}, all ? 'All jewellery' : sentence(slug.replaceAll('-', ' ')))), skeletons());
  const [{ products }, { collections }] = await Promise.all([api(`/api/sf/products${all ? '' : `?collection=${encodeURIComponent(slug)}`}`), api('/api/sf/collections')]);
  const name = all ? 'All jewellery' : collections.find((c) => c.slug === slug)?.name ?? 'Collection';
  setTitle(name);
  if (!products.length) {
    page(pageHead(name), empty('These pieces are in the showroom', 'Nothing from this collection is online yet. We can show you what we have in person or on a video call.',
      el('a', { href: '#/appointment', className: 'btn' }, 'Book a visit or video call'), link('#/collections/all', 'See all jewellery')));
    return;
  }

  const filters = [
    ['metal', 'Metal', (p) => p.metal, [...new Set(products.map((p) => p.metal))].map((v) => [v, sentence(v)])],
    ['purity', 'Purity', (p) => p.purity, [...new Set(products.map((p) => p.purity))].map((v) => [v, v])],
    ['price', 'Price', bandOf, BANDS.filter(([key]) => products.some((p) => bandOf(p) === key))],
  ].filter(([, , , choices]) => choices.length > 1); // only offer choices that would change what is on the page
  const asked = query.get('price');
  const active = { price: filters.some(([key, , , choices]) => key === 'price' && choices.some(([v]) => v === asked)) ? asked : null };
  let order = 'featured';
  const grid = el('div', { className: 'product-grid' });
  const found = el('span', { className: 'quiet', role: 'status' });
  const tabs = [];
  const groups = filters.map(([key, label, , choices]) => el('div', { className: 'chip-group', role: 'group', 'aria-label': label }, ...choices.map(([v, text]) => {
    const tab = button(text, () => { active[key] = active[key] === v ? null : v; draw(); }, 'chip');
    tabs.push([key, v, tab]);
    return tab;
  })));
  const clear = () => { filters.forEach(([key]) => { active[key] = null; }); draw(); tabs[0]?.[2].focus(); };
  function draw() {
    tabs.forEach(([key, v, tab]) => tab.setAttribute('aria-pressed', String(active[key] === v)));
    const list = products.filter((p) => filters.every(([key, , of]) => !active[key] || of(p) === active[key]));
    if (order !== 'featured') list.sort((a, b) => (a.pricing.total_price - b.pricing.total_price) * (order === 'low' ? 1 : -1));
    found.textContent = count(list.length);
    grid.replaceChildren(...(list.length ? list.map((p) => productCard(p))
      : [empty('No piece matches all of these', 'Clear the filters to see every piece here.', button('Clear filters', clear))]));
  }
  draw();
  page(pageHead(name),
    el('div', { className: 'toolbar' },
      el('div', { className: 'filter-set' }, ...groups),
      el('div', { className: 'toolbar-end' }, found,
        el('label', { className: 'sort' }, 'Sort by', el('select', { onchange: (e) => { order = e.target.value; draw(); } },
          el('option', { value: 'featured' }, 'Featured'), el('option', { value: 'low' }, 'Price, low to high'), el('option', { value: 'high' }, 'Price, high to low'))))),
    grid);
}

// ---- Product ----

function schemaProduct(p) {
  return el('script', { type: 'application/ld+json', textContent: JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: p.short_desc, image: p.media?.[0]?.url,
    offers: { '@type': 'Offer', priceCurrency: 'INR', price: (p.pricing.total_price / 100).toFixed(2), availability: 'https://schema.org/InStock' },
  }) });
}

const disclosure = (title, open, ...body) => el('details', { className: 'disclosure', open }, el('summary', {}, title, icon('plus')), el('div', {}, ...body));

async function renderProduct(slug) {
  page(el('div', { className: 'product-detail' }, el('div', { className: 'skeleton' })));
  const { products } = await api('/api/sf/products');
  const found = products.find((x) => x.slug === slug);
  if (!found) {
    page(empty('We could not find that piece', 'It may have been sold or taken off the site.', el('a', { href: '#/collections/gold', className: 'btn' }, 'Shop gold')));
    return;
  }
  const [p, saved] = await Promise.all([
    api(`/api/sf/products/${found.id}`),
    state.customer ? api('/api/sf/wishlist').then((r) => r.wishlist.some((w) => w.id === found.id)).catch(() => false) : false,
  ]);
  setTitle(p.name);

  const images = p.media.filter((m) => m.kind === 'image');
  const film = p.media.find((m) => m.kind === 'video');
  const main = el('div', { className: 'gallery-main' }, el('img', { src: imageFor(p), alt: p.name }), sparkle(imageFor(p)));
  const views = [
    ...images.map((m, i) => ({ thumb: el('img', { src: m.url, alt: '' }), label: `Photo ${i + 1}`, view: () => [el('img', { src: m.url, alt: p.name }), sparkle(m.url)].filter(Boolean) })),
    ...(film ? [{ thumb: 'Film', label: 'Film', view: () => el('video', { src: film.url, controls: true, playsInline: true }) }] : []),
  ];
  const thumbs = views.map(({ thumb, label, view }, i) => el('button', {
    type: 'button', 'aria-label': label, 'aria-pressed': String(i === 0),
    onclick: (e) => { main.classList.add('swapped'); main.replaceChildren(...[view()].flat()); thumbs.forEach((t) => t.setAttribute('aria-pressed', String(t === e.currentTarget))); },
  }, thumb));

  const add = button('Add to cart', () => run(add, () => addToCart(p)));
  let isSaved = saved;
  const save = el('button', { type: 'button', className: 'btn outline save-btn', onclick: () => {
    if (!state.customer) { toast('Sign in to save pieces', { label: 'Sign in', run: () => { window.location.hash = '#/account'; } }); return; }
    run(save, async () => { await api(`/api/sf/wishlist/${p.id}${isSaved ? '/remove' : ''}`, {}); isSaved = !isSaved; drawSave(); });
  } });
  const drawSave = () => { save.replaceChildren(icon('heart'), isSaved ? 'Saved' : 'Save'); save.setAttribute('aria-pressed', String(isSaved)); };
  drawSave();

  const specs = [
    ['Purity', p.purity], ['Net weight', grams(p)], p.gross_weight > 0 && ['Gross weight', `${Number(p.gross_weight).toFixed(2)} g`],
    p.bis_hallmark && ['Hallmark', 'BIS hallmarked'], p.huid && ['HUID', p.huid],
    p.diamond_carat > 0 && ['Diamond weight', `${p.diamond_carat} ct`], p.diamond_colour && ['Diamond colour', p.diamond_colour],
    p.diamond_clarity && ['Diamond clarity', p.diamond_clarity], p.diamond_cert && ['Certificate', p.diamond_cert],
  ].filter(Boolean);

  page(el('div', { className: 'product-detail' },
    el('div', {}, main,
      thumbs.length > 1 && el('div', { className: 'gallery-thumbs' }, ...thumbs),
      !images.length && el('p', { className: 'art-note' }, 'Drawing for reference. Ask us for photos, or see the piece on a video call.')),
    el('div', { className: 'product-info' },
      el('h1', {}, p.name),
      el('p', { className: 'quiet' }, p.short_desc || purityLine(p)),
      el('p', { className: 'product-price' }, rupees(p.pricing.total_price)),
      el('p', { className: 'quiet' }, "Includes GST, at today’s rate"),
      el('div', { className: 'detail-actions' }, add, save),
      link('#/appointment', 'See it in person or on a video call'),
      disclosure('How this price is worked out', true, ...ledger(p)),
      disclosure('Details', false, el('dl', { className: 'specs' }, ...specs.map(([k, v]) => el('div', {}, el('dt', {}, k), el('dd', {}, v)))),
        p.diamond_cert_url && el('a', { href: p.diamond_cert_url, target: '_blank', rel: 'noopener noreferrer', className: 'link' }, 'Open the diamond certificate')),
      p.full_desc && disclosure('About this piece', false, el('p', { className: 'quiet' }, p.full_desc)))),
  schemaProduct(p));
}

// ---- Rates ----

async function renderRates() {
  await refreshRates();
  page(pageHead("Today’s rates", 'The rate for the metal alone. Making, stones and 3% GST are added for each piece and shown on its page.'),
    state.rates.length
      ? el('dl', { className: 'rates-table' }, ...state.rates.map((r) => el('div', {},
        el('dt', {}, r.purity, el('small', {}, /^S/.test(r.purity) ? 'Silver' : 'Gold')),
        el('dd', {}, rupees(r.paise_per_gram), el('small', {}, ' a gram')))))
      : empty("Today’s rates are not set yet", 'Please check back shortly, or call the showroom.'));
}

// ---- Cart and checkout ----

// Mirrors the server: delivery is free once the pre-GST value passes ₹10,000.
function totals(fulfillment) {
  const sum = (key) => state.cart.reduce((s, i) => s + (i.pricing?.[key] ?? 0) * i.quantity, 0);
  const delivery = fulfillment === 'pickup' || sum('base_price') > 1000000 ? 0 : 15000;
  return { base: sum('base_price'), gst: sum('gst'), delivery, total: sum('total_price') + delivery };
}

function summary(rows, fulfillment, t, ...footer) {
  const row = (k, v, className) => el('div', { className }, el('dt', {}, k), el('dd', {}, v));
  return el('aside', { className: 'summary' }, el('h2', {}, 'Order summary'),
    el('dl', {}, ...rows.map(([k, v]) => row(k, v)), row('GST at 3%', rupees(t.gst)), fulfillment === 'pickup' ? row('Pick up', 'Free') : row('Insured delivery', t.delivery ? rupees(t.delivery) : 'Free'), row('Total', rupees(t.total), 'total')),
    ...footer);
}

async function removeFromCart(item) {
  await api(`/api/sf/cart/${item.id}/remove`, {});
  await renderCart();
  toast(`${item.name} removed`, { label: 'Undo', run: async () => {
    for (let n = 0; n < item.quantity; n++) await api('/api/sf/cart', { productId: item.product_id });
    if (window.location.hash === '#/cart') await renderCart(); else await refreshCart();
  } });
}

async function renderCart() {
  const [, { products }] = await Promise.all([refreshCart(), api('/api/sf/products')]);
  if (!state.cart.length) {
    page(pageHead('Your cart'), empty('Nothing here yet', 'Pieces you add will wait here while you look around.', el('a', { href: '#/collections/gold', className: 'btn' }, 'Shop gold')));
    return;
  }
  page(pageHead('Your cart'), el('div', { className: 'split' },
    el('div', { className: 'cart-items' }, ...state.cart.map((i) => {
      const p = products.find((x) => x.id === i.product_id);
      const remove = button('Remove', () => run(remove, () => removeFromCart(i)), 'link');
      remove.setAttribute('aria-label', `Remove ${i.name}`);
      return el('article', { className: 'cart-item' },
        el('img', { src: imageFor(p ?? i), alt: '' }),
        el('div', {},
          el('h2', {}, p ? el('a', { href: `#/product/${p.slug}` }, i.name) : i.name),
          el('p', { className: 'quiet' }, `${i.purity}, ${grams(i)}${i.quantity > 1 ? `, quantity ${i.quantity}` : ''}`),
          remove),
        el('p', { className: 'cart-item-price' }, rupees(i.pricing.total_price * i.quantity)));
    })),
    summary([['Pieces before GST', rupees(totals().base)]], 'ship', totals('ship'),
      el('a', { href: '#/checkout', className: 'btn wide' }, 'Go to checkout'),
      el('p', {}, "Prices follow today’s gold rate until you pay."))));
}

const choice = (name, value, title, detail, checked, onchange) => el('label', { className: 'choice' },
  el('input', { type: 'radio', name, value, checked, onchange }), el('span', {}, el('b', {}, title), detail));

async function renderCheckout() {
  if (!state.customer) { renderLogin('Sign in to check out'); return; }
  await refreshCart();
  if (!state.cart.length) { window.location.hash = '#/cart'; return; }
  const c = state.customer;
  let fulfillment = 'ship';
  // The law asks for a PAN from ₹2,00,000. A saved one is never shown again, only noted.
  const pan = field('PAN', { maxLength: 10, autocomplete: 'off' }, {
    hint: 'Needed by law for orders of ₹2,00,000 or more.', check: (v) => (/^[A-Za-z]{5}\d{4}[A-Za-z]$/.test(v) ? '' : 'Enter your PAN, such as ABCDE1234F'),
  });
  // With a coupon the server works out the price; without one the page adds up the cart.
  let quote = null;
  const due = () => {
    if (!quote) return totals(fulfillment);
    const q = quote[fulfillment];
    return { base: q.subtotal, gst: q.gst, delivery: q.shipping, total: q.total };
  };
  const coupon = field('Coupon code', { maxLength: 30, autocomplete: 'off', autocapitalize: 'characters' });
  const apply = button('Apply', () => useCoupon(), 'btn outline');
  const useCoupon = async () => {
    if (!coupon.value) { coupon.setError('Enter a code first'); coupon.input.focus(); return; }
    apply.disabled = true;
    try {
      quote = await api('/api/sf/checkout/quote', { couponCode: coupon.value });
      draw();
      dropCoupon.focus();
    } catch (e) {
      coupon.setError(e.message);
    } finally {
      apply.disabled = false;
    }
  };
  coupon.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); useCoupon(); } });
  const dropCoupon = button('Remove coupon', () => { quote = null; coupon.input.value = ''; draw(); coupon.input.focus(); }, 'link');
  const couponBox = () => {
    if (quote) return el('div', { className: 'coupon', role: 'status' }, el('p', {}, `${quote.code} is applied.`), dropCoupon);
    return state.shop.coupons ? el('div', { className: 'coupon' }, coupon.node, apply) : null;
  };
  const needsPan = () => !state.shop.demo && due().total >= 20000000 && !c.has_pan;
  const f = {
    ship_name: field('Full name', { value: c.name ?? '', autocomplete: 'name' }, { check: required('Enter the name for this order') }),
    ship_phone: field('Mobile number', { value: c.phone?.startsWith('demo-') ? '' : c.phone ?? '', type: 'tel', autocomplete: 'tel' }, { check: isPhone }),
    ship_line: field('Address', { value: c.address_line ?? '', autocomplete: 'street-address' }, { check: required('Enter your house and street') }),
    ship_city: field('City', { value: c.city ?? '', autocomplete: 'address-level2' }, { check: required('Enter your city') }),
    ship_state: field('State', { value: c.state ?? '', autocomplete: 'address-level1' }, { check: required('Enter your state') }),
    pincode: field('Pincode', { value: c.pincode ?? '', inputMode: 'numeric', maxLength: 6, autocomplete: 'postal-code' }, { check: isPincode }),
  };
  f.pincode.input.addEventListener('blur', async () => {
    if (isPincode(f.pincode.value)) { f.pincode.help.textContent = ''; return; }
    const { serviceable, courier } = await api(`/api/sf/pincode?pincode=${f.pincode.value}`).catch(() => ({}));
    f.pincode.help.className = serviceable ? 'ok' : '';
    f.pincode.help.textContent = serviceable ? `We deliver here${courier ? ` with ${courier}` : ''}` : 'We do not deliver here yet. You can still pick up from the showroom.';
  });

  const error = el('p', { className: 'form-error', role: 'alert' });
  const wanted = () => ({
    ship_name: f.ship_name, ship_phone: f.ship_phone,
    ...(fulfillment === 'ship' ? { ship_line: f.ship_line, ship_city: f.ship_city, ship_state: f.ship_state, pincode: f.pincode } : {}),
    ...(needsPan() ? { pan } : {}),
  });
  const pay = button(state.shop.demo ? 'Place trial order' : 'Pay securely', async () => {
    error.textContent = '';
    if (!allValid(Object.values(wanted()))) return;
    pay.disabled = true;
    try {
      const values = Object.fromEntries(Object.entries(wanted()).map(([k, x]) => [k, x.value]));
      const order = await api('/api/sf/checkout/init', { fulfillment, ...values, couponCode: quote?.code });
      if (values.pan) c.has_pan = true;
      const finish = async (paid) => {
        await api('/api/sf/checkout/confirm', { orderId: order.orderId, ...paid });
        await refreshCart();
        window.location.hash = '#/account/orders';
        setTimeout(() => toast(order.demo ? `Trial order ${order.number} placed. No money was taken.` : `Thank you. Order ${order.number} is confirmed.`), 300);
      };
      if (order.demo) await finish();
      else await openRazorpay(order.checkout, error, finish);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      pay.disabled = false;
    }
  }, 'btn wide');

  const address = el('div', { style: { display: 'contents' } }, f.ship_line.node, el('div', { className: 'form-row' }, f.ship_city.node, f.ship_state.node, f.pincode.node));
  const addressTitle = el('h2', {}, 'Your address');
  const order = el('div', { style: { display: 'contents' } });
  // Pick up needs no address and has no delivery charge.
  const draw = () => {
    address.hidden = fulfillment === 'pickup';
    addressTitle.textContent = fulfillment === 'pickup' ? 'Who will collect it?' : 'Your address';
    pan.node.hidden = !needsPan();
    const rows = state.cart.map((i) => [i.quantity > 1 ? `${i.name}, ${i.quantity}` : i.name, rupees(i.pricing.base_price * i.quantity)]);
    if (quote) rows.push([`Coupon ${quote.code}`, quote.kind === 'free_shipping' ? 'Free delivery' : `−${rupees(quote[fulfillment].couponDiscount)}`]);
    order.replaceChildren(state.shop.demo
      ? summary(rows, fulfillment, due(), couponBox(), error, pay, el('p', {}, 'Trial order: no payment is taken and nothing will be sent. Use made-up details.'))
      : state.shop.online_payment
      ? summary(rows, fulfillment, due(), couponBox(), error, pay, el('p', {}, 'You pay through Razorpay. The final amount is confirmed there.'))
      : summary(rows, fulfillment, due(), el('p', { className: 'form-error' }, 'Online payment is not open yet.'),
        el('p', {}, `To buy these pieces, ${state.shop.shop_phone ? `call ${state.shop.shop_phone} or ` : ''}book a visit. Your cart will be kept.`),
        el('a', { href: '#/appointment', className: 'btn wide' }, 'Book a visit or video call')));
  };
  const choose = (value) => () => { fulfillment = value; draw(); };

  page(pageHead('Checkout'), el('div', { className: 'split' },
    el('div', {},
      el('div', { className: 'form-block' }, el('h2', {}, 'How would you like to receive it?'),
        el('div', { className: 'choices', role: 'radiogroup', 'aria-label': 'Delivery or pick up' },
          choice('fulfillment', 'ship', 'Home delivery', 'By insured courier', true, choose('ship')),
          choice('fulfillment', 'pickup', 'Pick up', 'From the showroom', false, choose('pickup')))),
      el('div', { className: 'form-block' }, addressTitle,
        el('div', { className: 'form-row' }, f.ship_name.node, f.ship_phone.node), address, pan.node)),
    order));
  draw();
}

// Opens Razorpay's payment window. `paid` gets its signed answer, which the server then checks.
async function openRazorpay(checkout, errorNode, paid) {
  if (!window.Razorpay) {
    await new Promise((done, fail) => {
      const s = el('script', { src: 'https://checkout.razorpay.com/v1/checkout.js' });
      s.addEventListener('load', done);
      s.addEventListener('error', () => {
        s.remove();
        fail(new Error('The payment window did not open. Check your connection and try again.'));
      });
      document.head.append(s);
    });
  }
  new window.Razorpay({
    ...checkout,
    handler: async (answer) => {
      try { await paid(answer); } catch (e) { errorNode.textContent = e.message; }
    },
    modal: { ondismiss: () => { errorNode.textContent = 'The payment was not completed. You can try again when you are ready.'; } },
  }).open();
}

// ---- Saved pieces ----

async function renderWishlist() {
  if (!state.customer) { renderLogin('Sign in to see your saved pieces'); return; }
  const { wishlist } = await api('/api/sf/wishlist');
  page(pageHead('Saved pieces'), wishlist.length
    ? el('div', { className: 'product-grid' }, ...wishlist.map((p) => productCard(p, {
      label: `Remove ${p.name} from saved pieces`, name: 'close', run: async () => {
        await api(`/api/sf/wishlist/${p.id}/remove`, {});
        await renderWishlist();
        toast(`${p.name} removed`, { label: 'Undo', run: async () => { await api(`/api/sf/wishlist/${p.id}`, {}); route(); } });
      },
    })))
    : empty('Nothing saved yet', 'Choose Save on any piece and it will be kept here for you.', el('a', { href: '#/collections/gold', className: 'btn' }, 'Shop gold')));
}

// ---- Account ----

// Pieces chosen before signing in come along to the customer's own cart.
async function bringCart(guestCart) {
  await refreshCart();
  const have = new Set(state.cart.map((i) => i.product_id));
  for (const i of guestCart.filter((g) => !have.has(g.product_id))) {
    for (let n = 0; n < i.quantity; n++) await api('/api/sf/cart', { productId: i.product_id });
  }
  await refreshCart();
}

function renderLogin(title = 'Sign in') {
  const phone = field('Mobile number', { type: 'tel', autocomplete: 'tel', maxLength: 15 }, { hint: 'We will send a 6-digit code on WhatsApp.', check: isPhone });
  const code = field('Code', { inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 6 }, { check: (v) => (/^\d{6}$/.test(v) ? '' : 'Enter the 6 digits we sent you') });
  code.node.hidden = true;
  if (state.shop.demo_sign_in) {
    const enter = button('Continue as a trial shopper', () => run(enter, async () => {
      const guestCart = state.cart;
      state.customer = (await api('/api/sf/demo/sign-in', {})).customer;
      await bringCart(guestCart);
      route();
    }), 'btn wide');
    app.replaceChildren(el('div', { className: 'auth' }, el('img', { src: '/store/media/ear-cuff.jpg', alt: '' }),
      el('div', { className: 'form' }, el('h1', {}, title),
        el('p', {}, 'This is a trial shop. You can go all the way to a placed order without a mobile number or payment.'), enter)));
    return;
  }
  if (!state.shop.sign_in) {
    app.replaceChildren(el('div', { className: 'page' }, empty('Online sign-in is not open yet',
      `Please ${state.shop.shop_phone ? `call ${state.shop.shop_phone}` : 'visit the showroom'} to buy a piece or book a visit.`,
      el('a', { href: '#/collections/gold', className: 'btn' }, 'Shop gold'))));
    return;
  }
  const error = el('p', { className: 'form-error', role: 'alert' });
  let sent = false;

  const send = async () => {
    await api('/api/sf/otp/send', { phone: phone.value });
    sent = true;
    code.node.hidden = false;
    resend.hidden = false;
    submit.textContent = 'Sign in';
    code.input.focus();
  };
  const attempt = async (btn, task) => {
    error.textContent = '';
    btn.disabled = true;
    try { await task(); } catch (e) { error.textContent = e.message; } finally { btn.disabled = false; }
  };
  const submit = el('button', { type: 'submit', className: 'btn wide' }, 'Send code');
  const resend = button('Send a new code', () => { if (phone.validate()) attempt(resend, send); }, 'link');
  resend.hidden = true;

  const form = el('form', { className: 'form', noValidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (!allValid(sent ? [phone, code] : [phone])) return;
    attempt(submit, sent ? async () => {
      const guestCart = state.cart;
      state.customer = (await api('/api/sf/otp/verify', { phone: phone.value, code: code.value })).customer;
      await bringCart(guestCart);
      route();
    } : send);
  } }, el('h1', {}, title), phone.node, code.node, error, submit, resend);
  app.replaceChildren(el('div', { className: 'auth' }, el('img', { src: '/store/media/ear-cuff.jpg', alt: '' }), form));
}

async function renderAccount(section = 'profile') {
  if (!state.customer) { renderLogin(); return; }
  const panels = { profile: ['Profile', profilePanel], orders: ['Orders', ordersPanel], schemes: ['Savings schemes', schemesPanel], appointments: ['Appointments', appointmentsPanel] };
  const [, build] = panels[section] ?? panels.profile;
  const signOut = button('Sign out', () => run(signOut, async () => {
    await api('/api/sf/logout', {});
    state.customer = null;
    await refreshCart();
    window.location.hash = '#/';
  }), '');
  page(pageHead(state.customer.name ? `Hello, ${state.customer.name}` : 'Your account'),
    el('div', { className: 'account-layout' },
      el('nav', { className: 'account-nav', 'aria-label': 'Account' },
        ...Object.entries(panels).map(([key, [label]]) => el('a', { href: `#/account/${key}`, 'aria-current': section === key ? 'page' : null }, label)), signOut),
      await build()));
}

const panel = (title, ...children) => el('section', { className: 'panel' }, el('h2', {}, title), ...children);
// On a phone each row becomes its own block with the heading beside every value. The roles keep it a table for screen readers.
const table = (heads, rows) => el('div', { className: 'table-wrap' }, el('table', { role: 'table' },
  el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, ...heads.map((h) => el('th', { scope: 'col', role: 'columnheader' }, h)))),
  el('tbody', { role: 'rowgroup' }, ...rows.map((r) => el('tr', { role: 'row' }, ...r.map((cell, i) => el('td', { role: 'cell', 'data-label': heads[i] }, cell)))))));

async function profilePanel() {
  const c = state.customer;
  const optional = (test, message) => (v) => (!v || test.test(v) ? '' : message);
  const f = {
    name: field('Full name', { value: c.name ?? '', autocomplete: 'name' }),
    email: field('Email', { value: c.email ?? '', type: 'email', autocomplete: 'email' }, { check: optional(/^\S+@\S+\.\S+$/, 'Enter an email like name@example.com') }),
    pan: field('PAN', { maxLength: 10, autocomplete: 'off' }, { hint: c.has_pan ? 'Your PAN is saved. Enter it again only to change it.' : 'Needed only for orders of ₹2,00,000 or more.', check: optional(/^[A-Za-z]{5}\d{4}[A-Za-z]$/, 'A PAN looks like ABCDE1234F') }),
    address_line: field('Address', { value: c.address_line ?? '', autocomplete: 'street-address' }),
    city: field('City', { value: c.city ?? '', autocomplete: 'address-level2' }),
    state: field('State', { value: c.state ?? '', autocomplete: 'address-level1' }),
    pincode: field('Pincode', { value: c.pincode ?? '', inputMode: 'numeric', maxLength: 6, autocomplete: 'postal-code' }, { check: optional(/^\d{6}$/, 'Enter a 6-digit pincode') }),
  };
  const phone = field('Mobile number', { value: c.phone, disabled: true }, { hint: 'This is how you sign in.' });
  const whatsapp = el('input', { type: 'checkbox', checked: !!c.whatsapp_opt_in });
  const email = el('input', { type: 'checkbox', checked: !!c.email_opt_in });
  const save = el('button', { type: 'submit', className: 'btn' }, 'Save changes');
  return panel('Profile', el('form', { className: 'form', noValidate: true, onsubmit: (e) => {
    e.preventDefault();
    if (!allValid(Object.values(f))) return;
    run(save, async () => {
      const values = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value]));
      state.customer = (await api('/api/sf/me', { ...values, pan: values.pan.toUpperCase(), whatsapp_opt_in: whatsapp.checked, email_opt_in: email.checked })).customer;
      toast('Changes saved');
    });
  } },
  el('div', { className: 'form-row' }, f.name.node, phone.node), el('div', { className: 'form-row' }, f.email.node, f.pan.node), f.address_line.node,
  el('div', { className: 'form-row' }, f.city.node, f.state.node, f.pincode.node),
  el('div', {}, el('label', { className: 'check' }, whatsapp, 'Send me order updates on WhatsApp'), el('label', { className: 'check' }, email, 'Send me order updates by email')),
  el('div', {}, save)));
}

async function ordersPanel() {
  const { orders } = await api('/api/sf/orders');
  return panel('Orders', orders.length
    ? table(['Order', 'Date', 'Total', 'Status', 'Tracking'], orders.map((o) => [o.number, dateStr(o.created_at), rupees(o.total), status(o.status), o.tracking_id || 'Not sent yet']))
    : empty('No orders yet', 'When you buy a piece, you can follow it here.', el('a', { href: '#/collections/gold', className: 'btn' }, 'Shop gold')));
}

async function schemePaid(paid) {
  await api('/api/sf/schemes/confirm', paid);
  if (window.location.hash === '#/account/schemes') await route(); else window.location.hash = '#/account/schemes';
  setTimeout(() => toast('Thank you. This month is paid.'), 300);
}
function payMonth(scheme) {
  const error = el('p', { className: 'form-error', role: 'alert' });
  const pay = button(`Pay month ${scheme.count + 1}`, () => run(pay, async () => {
    error.textContent = '';
    await openRazorpay((await api(`/api/sf/schemes/${scheme.id}/pay`, {})).checkout, error, schemePaid);
  }));
  return el('div', {}, pay, error);
}

async function schemesPanel() {
  const { schemes } = await api('/api/sf/schemes');
  if (!schemes.length) return panel('Savings schemes', empty('No savings scheme yet', 'Put aside from ₹500 a month towards your next piece.', el('a', { href: '#/schemes', className: 'btn' }, 'Start a savings scheme')));
  return panel('Savings schemes', ...schemes.map((s) => el('article', { className: 'scheme' },
    el('div', { className: 'scheme-head' }, el('div', {}, el('h3', {}, s.number), el('p', { className: 'quiet' }, `${rupees(s.monthly)} a month for ${s.months} months`)), status(s.status)),
    s.status === 'active' && s.count < s.months && state.shop.online_payment && payMonth(s),
    el('progress', { max: s.months, value: s.count, 'aria-label': 'Instalments paid' }),
    el('p', { className: 'quiet' }, `${s.count} of ${s.months} instalments paid, ${rupees(s.paid)} so far`),
    s.installments.length > 0 && table(['Date', 'Amount', 'Payment'], s.installments.map((i) => [dateStr(i.created_at), rupees(i.amount), i.razorpay_payment_id || 'Not recorded'])))),
  link('#/schemes', 'Start another scheme'));
}

async function appointmentsPanel() {
  const { appointments } = await api('/api/sf/appointments');
  return panel('Appointments', appointments.length
    ? [table(['Type', 'When', 'Status'], appointments.map((a) => [a.kind === 'video_call' ? 'Video call' : 'Showroom visit', new Date(a.scheduled_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), status(a.status)])), link('#/appointment', 'Book another')]
    : empty('Nothing booked', 'See pieces in the showroom, or on a video call from home.', el('a', { href: '#/appointment', className: 'btn' }, 'Book a visit or video call')));
}

// ---- Services ----

async function renderSchemes() {
  if (!state.customer) { renderLogin('Sign in to start saving'); return; }
  const amount = field('Monthly amount in rupees', { inputMode: 'numeric', value: '5000' }, { hint: 'From ₹500.', check: (v) => (Number(v) >= 500 ? '' : 'Enter ₹500 or more') });
  const months = field('Number of months', { inputMode: 'numeric', value: '11' }, { hint: 'Up to 11.', check: (v) => (/^\d+$/.test(v) && v >= 1 && v <= 11 ? '' : 'Choose between 1 and 11 months') });
  const total = el('p', { className: 'quiet', role: 'status' });
  const draw = () => { const sum = Number(amount.value) * Number(months.value); total.textContent = sum > 0 ? `You will have saved ${rupees(sum * 100)}.` : ''; };
  amount.input.addEventListener('input', draw);
  months.input.addEventListener('input', draw);
  draw();
  const error = el('p', { className: 'form-error', role: 'alert' });
  const pay = el('button', { type: 'submit', className: 'btn' }, 'Pay the first month');
  page(pageHead('Save a little each month', 'Choose an amount and how long to save. You pay the first month now and the rest month by month.'),
    el('form', { className: 'form', noValidate: true, onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      if (!allValid([amount, months])) return;
      pay.disabled = true;
      try {
        const result = await api('/api/sf/schemes', { monthly: Number(amount.value), months: Number(months.value) });
        await openRazorpay(result.checkout, error, schemePaid);
      } catch (err) { error.textContent = err.message; } finally { pay.disabled = false; }
    } }, el('div', { className: 'form-row' }, amount.node, months.node), total, error, el('div', {}, pay)));
}

async function renderAppointment() {
  if (!state.customer) { renderLogin('Sign in to book a time'); return; }
  let kind = 'in_store';
  const days = Array.from({ length: 10 }, (_, i) => new Date(Date.now() + (i + 1) * 86400000));
  const key = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const picked = { day: key(days[0]), time: null };
  const picker = (name, options) => {
    const chips = options.map(([value, label]) => {
      const chip = button(label, () => { picked[name] = value; error.textContent = ''; mark(); }, 'chip');
      return [value, chip];
    });
    const mark = () => chips.forEach(([v, chip]) => chip.setAttribute('aria-pressed', String(picked[name] === v)));
    mark();
    return el('div', { className: 'chips' }, ...chips.map(([, chip]) => chip));
  };
  const error = el('p', { className: 'form-error', role: 'alert' });
  const note = field('What would you like to see?', {}, { hint: 'Optional. For example, a bridal necklace around 40 g.' });
  const book = button('Book this time', () => {
    if (!picked.time) { error.textContent = 'Choose a time first'; return; }
    run(book, async () => {
      await api('/api/sf/appointments', { kind, scheduledAt: `${picked.day}T${picked.time}:00`, note: note.value });
      window.location.hash = '#/account/appointments';
      setTimeout(() => toast('Your request is in. We will confirm the time with you.'), 300);
    });
  });
  page(pageHead('Book a visit or video call', 'Tell us what you have in mind and we will have pieces ready.'),
    el('div', { className: 'form' },
      el('div', { className: 'choices', role: 'radiogroup', 'aria-label': 'Type of appointment' },
        choice('kind', 'in_store', 'Showroom visit', state.shop.shop_address || 'At our showroom', true, () => { kind = 'in_store'; }),
        choice('kind', 'video_call', 'Video call', 'Google Meet or WhatsApp', false, () => { kind = 'video_call'; })),
      el('fieldset', {}, el('legend', {}, 'Day'), picker('day', days.map((d) => [key(d), d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })]))),
      el('fieldset', {}, el('legend', {}, 'Time'), picker('time', [['11:00', '11 am'], ['12:00', '12 noon'], ['15:00', '3 pm'], ['16:00', '4 pm'], ['17:00', '5 pm']])),
      note.node, error, el('div', {}, book)));
}

boot();
