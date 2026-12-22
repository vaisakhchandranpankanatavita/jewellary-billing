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
};
const ASSURANCE_ICONS = {
  rupee: '<path d="M7 5h10M7 9h10M14.5 19 7 12.5h3.5a4 4 0 0 0 0-7.5"/>',
  truck: '<path d="M3 6h11v10H3zM14 9h4l3 3.5V16h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  video: '<path d="M3 6.5h12v11H3zM15 10.5l6-3.5v10l-6-3.5"/>',
  saving: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
};
const icon = (name) => {
  const shape = ICON[name] ?? ASSURANCE_ICONS[name];
  const box = document.createElement('template');
  box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${shape}</svg>`;
  return box.content.firstChild;
};

const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const dateStr = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const sentence = (s) => { const t = String(s ?? '').replaceAll('_', ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
const grams = (p) => `${Number(p.net_weight).toFixed(2)} g`;
const purityLine = (p) => `${p.purity} ${p.metal && p.metal !== 'diamond' ? p.metal : 'gold'}, ${grams(p)}`;
const status = (s) => el('span', { className: `status status-${s}` }, sentence(s));
const link = (href, text) => el('a', { href, className: 'link' }, text);
const button = (text, onclick, className = 'btn') => el('button', { type: 'button', className, onclick }, text);
const pageHead = (title, intro) => el('header', { className: 'page-head' }, el('h1', {}, title), intro && el('p', {}, intro));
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
  return { node, input, help, validate, get value() { return input.value.trim(); } };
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
  $('cart-count').textContent = count;
  $('cart-count').hidden = count === 0;
  $('cart-link').setAttribute('aria-label', count ? `Cart, ${count} ${count === 1 ? 'piece' : 'pieces'}` : 'Cart');
}

const PAGES = {
  collections: ['Collection', renderCollection], product: ['Jewellery', renderProduct], rates: ["Today's rates", renderRates],
  cart: ['Your cart', renderCart], checkout: ['Checkout', renderCheckout], wishlist: ['Saved pieces', renderWishlist],
  account: ['Your account', renderAccount], schemes: ['Gold savings scheme', renderSchemes], appointment: ['Book a visit', renderAppointment],
};
const setTitle = (title) => { document.title = [title, state.shop.shop_name || 'Jewellery store'].filter(Boolean).join(' | '); };

async function route() {
  const hash = window.location.hash;
  const [section, sub] = hash.slice(1).split('?')[0].split('/').filter(Boolean);
  const [title, render] = PAGES[section] ?? [null, renderHome];
  setTitle(title);
  document.querySelectorAll('#main-nav a').forEach((a) => {
    if (a.getAttribute('href') === hash) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  try {
    await render(sub);
  } catch {
    page(empty('This page did not load', 'Check your connection, then try again.', button('Try again', route)));
  }
}
$('footer-year').textContent = new Date().getFullYear();
$('to-top').addEventListener('click', () => window.scrollTo({ top: 0 }));
window.addEventListener('hashchange', () => { document.querySelector('.toast')?.remove(); window.scrollTo({ top: 0, behavior: 'instant' }); route(); });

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
      second && el('img', { src: second, alt: '', className: 'img-alt', loading: 'lazy' })),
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

// A picture with a heading and a way in. The text sits on a dark fade so it reads on any photo.
const banner = (className, href, src, title, text, action, eager) => el('a', { href, className: `banner ${className}` },
  photo(src, '', eager),
  el('div', {}, el('h2', {}, title), text && el('p', {}, text), el('span', { className: 'banner-cta' }, action)));

function hero() {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const film = el('video', {
    src: '/store/media/hero.mp4', poster: '/store/media/hero-poster.jpg', muted: true, loop: true, playsInline: true, autoplay: !still, 'aria-hidden': 'true',
  });
  const toggle = el('button', { type: 'button', className: 'film-toggle', onclick: () => { if (film.paused) film.play(); else film.pause(); } });
  const sync = () => { toggle.replaceChildren(icon(film.paused ? 'play' : 'pause')); toggle.setAttribute('aria-label', film.paused ? 'Play film' : 'Pause film'); };
  film.addEventListener('play', sync);
  film.addEventListener('pause', sync);
  sync();
  return el('section', { className: 'hero' },
    el('div', { className: 'hero-main' }, film,
      el('div', { className: 'hero-copy' },
        el('h1', {}, "Gold at today's rate"),
        el('p', {}, 'Gold and diamond jewellery, with the metal, making, stones and GST shown for every piece.'),
        el('div', { className: 'hero-actions' },
          el('a', { href: '#/collections/gold', className: 'btn light on-film' }, 'Shop gold'),
          el('a', { href: '#/collections/diamond', className: 'btn ghost on-film' }, 'Shop diamonds'))),
      toggle),
    banner('hero-side', '#/collections/bridal', 'products/emerald-drops-styled', 'The bridal edit', null, 'Shop bridal', true),
    banner('hero-side', '#/collections/daily-wear', 'products/pearl-hoops-styled', 'Everyday gold', null, 'Shop daily wear', true));
}


function shelf(products) {
  const grid = el('div', { className: 'product-grid' });
  const sets = [['New arrivals', [...products].sort((a, b) => b.id - a.id)], ['Featured', products.filter((p) => p.featured)]].filter(([, list]) => list.length);
  const tabs = sets.map(([label, list]) => button(label, (e) => show(e.currentTarget, list), 'tab'));
  function show(tab, list) {
    tabs.forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
    grid.replaceChildren(...list.slice(0, 8).map((p) => productCard(p)));
  }
  show(tabs[0], sets[0][1]);
  return el('section', { className: 'section', style: { paddingTop: '0' } },
    el('div', { className: 'shelf-head' }, el('h2', {}, 'From the showcase'), el('div', { className: 'tabs' }, ...tabs)), grid);
}

function ledgerBand(products) {
  // The clearest example has stones as well as metal and making.
  const p = products.find((x) => x.featured && x.pricing.stone && x.pricing.metal) ?? products.find((x) => x.pricing.metal);
  if (!p) return null;
  return el('section', { className: 'ledger-band' }, el('div', { className: 'section ledger-layout' },
    el('div', { className: 'ledger-piece' },
      el('h2', {}, 'See where every rupee goes'),
      el('p', {}, "Gold moves daily, so our prices do too. Each piece is worked out from today's rate, and you see the working before you buy."),
      el('figure', {}, el('img', { src: imageFor(p), alt: '', loading: 'lazy' })),
      link(`#/product/${p.slug}`, `View the ${p.name}`)),
    el('div', {}, el('p', { className: 'ledger-total' }, rupees(p.pricing.total_price)), ...ledger(p))));
}

// What the shop does for every order. Each line is true of the site as it works today.
function assurances() {
  const items = [
    ['rupee', 'Price shown in full', 'Metal, making, stones and GST', '#/rates'],
    ['truck', 'Free insured delivery', 'Over ₹10,000 before GST', '#/collections/gold'],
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
      photo(TILES[c.slug] ?? 'pendant'),
      el('span', {}, el('b', {}, c.name), `${c.pieces.length} ${c.pieces.length === 1 ? 'piece' : 'pieces'}`))))));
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
  new ResizeObserver(sync).observe(track);
  return el('div', {}, el('div', { className: 'rail-controls' }, back, next), track);
}

function budget(products) {
  const bands = [
    ['Under ₹50,000', (v) => v < 5000000],
    ['₹50,000 to ₹1,50,000', (v) => v >= 5000000 && v <= 15000000],
    ['Above ₹1,50,000', (v) => v > 15000000],
  ].map(([label, fits]) => [label, products.filter((p) => fits(p.pricing.total_price)).sort((a, b) => a.pricing.total_price - b.pricing.total_price)])
    .filter(([, list]) => list.length);
  if (!bands.length) return null;
  const holder = el('div');
  const tabs = bands.map(([label, list]) => button(label, (e) => show(e.currentTarget, label, list), 'chip'));
  function show(tab, label, list) {
    tabs.forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
    holder.replaceChildren(rail(label, list.map((p) => productCard(p))));
  }
  // Open on the fullest range, so the row never starts with a single piece.
  const first = bands.indexOf(bands.reduce((a, b) => (b[1].length > a[1].length ? b : a)));
  show(tabs[first], ...bands[first]);
  return el('section', { className: 'section tight' }, el('h2', {}, 'Shop by budget'),
    el('div', { className: 'filter-set budget-set' }, ...tabs), holder);
}

function rateStrip() {
  const rows = ['24K', '22K', '18K', '14K'].map((p) => state.rates.find((r) => r.purity === p)).filter(Boolean);
  if (!rows.length) return null;
  return el('section', { className: 'rate-strip' }, el('div', { className: 'section' },
    el('h2', {}, "Today's gold rate"),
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
  const tabs = kinds.map(([label, list]) => button(label, (e) => show(e.currentTarget, list), 'chip'));
  function show(tab, list) {
    tabs.forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
    grid.replaceChildren(...list.map((p) => productCard(p)));
  }
  show(tabs[0], products);
  return el('section', { className: 'section tight' }, el('h2', {}, 'Find your piece'),
    el('div', { className: 'filter-set budget-set' }, ...tabs), grid);
}

// A full-width photograph that drifts a little slower than the page.
const scene = (src, title, text, href, action, side = '') => el('section', { className: `scene ${side}` },
  photo(src),
  el('div', { className: 'scene-copy' }, el('h2', {}, title), el('p', {}, text),
    el('a', { href, className: 'btn light on-film' }, action)));

async function renderHome() {
  if (!app.querySelector('.hero')) app.replaceChildren(hero());
  const [{ collections }, { products }] = await Promise.all([api('/api/sf/collections'), api('/api/sf/products')]);
  const withPieces = products.length ? await Promise.all(collections.map(async (c) => (
    { ...c, pieces: (await api(`/api/sf/products?collection=${encodeURIComponent(c.slug)}`)).products }))) : [];
  app.replaceChildren(...[
    app.querySelector('.hero') ?? hero(),
    assurances(),
    categories(withPieces),
    products.length ? shelf(products) : null,
    el('div', { className: 'duo' },
      banner('', '#/collections/diamond', 'products/diamond-pendant-styled', 'Diamonds, set in gold', 'Rings, pendants and drops.', 'Shop diamonds'),
      banner('', '#/collections/gold', 'products/bangle-set', 'Bangles to stack', '22K and 18K gold.', 'Shop gold')),
    budget(products),
    scene('hero-poster', 'Try it on first', 'Come to the showroom, or see a piece on a video call.', '#/appointment', 'Book a visit'),
    products.length ? everyPiece(products) : null,
    rateStrip(),
    ledgerBand(products),
    scene('bangles', 'Save a little each month', 'From ₹500 a month, for up to 11 months, towards your next piece.', '#/schemes', 'Start saving', 'end'),
  ].filter(Boolean));
}

// ---- Collection ----

async function renderCollection(slug = 'gold') {
  page(el('div', { className: 'page-head' }, el('h1', {}, sentence(slug.replaceAll('-', ' ')))), skeletons());
  const [{ products }, { collections }] = await Promise.all([api(`/api/sf/products?collection=${encodeURIComponent(slug)}`), api('/api/sf/collections')]);
  const name = collections.find((c) => c.slug === slug)?.name ?? 'Collection';
  setTitle(name);
  if (!products.length) {
    page(pageHead(name), empty('These pieces are in the showroom', 'Nothing from this collection is online yet. We can show you what we have in person or on a video call.',
      el('a', { href: '#/appointment', className: 'btn' }, 'Book a visit or video call'), link('#/collections/gold', 'Shop gold')));
    return;
  }

  const active = { purity: null, metal: null };
  let order = 'featured';
  const grid = el('div', { className: 'product-grid' });
  const count = el('span', { className: 'quiet', role: 'status' });
  // Only offer choices that would change what is on the page.
  const chips = ['metal', 'purity'].flatMap((key) => {
    const values = [...new Set(products.map((p) => p[key]))];
    return values.length < 2 ? [] : values.map((v) => {
      const chip = button(sentence(v), () => { active[key] = active[key] === v ? null : v; draw(); }, 'chip');
      return { key, v, chip };
    });
  });
  function draw() {
    chips.forEach(({ key, v, chip }) => chip.setAttribute('aria-pressed', String(active[key] === v)));
    const list = products.filter((p) => Object.entries(active).every(([k, v]) => !v || p[k] === v));
    if (order !== 'featured') list.sort((a, b) => (a.pricing.total_price - b.pricing.total_price) * (order === 'low' ? 1 : -1));
    count.textContent = `${list.length} ${list.length === 1 ? 'piece' : 'pieces'}`;
    grid.replaceChildren(...(list.length ? list.map((p) => productCard(p)) : [el('p', { className: 'quiet' }, 'No piece matches both choices. Turn one off to see more.')]));
  }
  draw();
  page(pageHead(name),
    el('div', { className: 'toolbar' },
      el('div', { className: 'filter-set', role: 'group', 'aria-label': 'Filter' }, ...chips.map((c) => c.chip), count),
      el('label', { className: 'sort' }, 'Sort by', el('select', { onchange: (e) => { order = e.target.value; draw(); } },
        el('option', { value: 'featured' }, 'Featured'), el('option', { value: 'low' }, 'Price, low to high'), el('option', { value: 'high' }, 'Price, high to low')))),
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
  const main = el('div', { className: 'gallery-main' }, el('img', { src: imageFor(p), alt: p.name }));
  const views = [
    ...images.map((m, i) => ({ thumb: el('img', { src: m.url, alt: '' }), label: `Photo ${i + 1}`, view: () => el('img', { src: m.url, alt: p.name }) })),
    ...(film ? [{ thumb: 'Film', label: 'Film', view: () => el('video', { src: film.url, controls: true, playsInline: true }) }] : []),
  ];
  const thumbs = views.map(({ thumb, label, view }, i) => el('button', {
    type: 'button', 'aria-label': label, 'aria-pressed': String(i === 0),
    onclick: (e) => { main.replaceChildren(view()); thumbs.forEach((t) => t.setAttribute('aria-pressed', String(t === e.currentTarget))); },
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
      el('p', { className: 'quiet' }, "Includes GST, at today's rate"),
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
  page(pageHead("Today's rates", 'The rate for the metal alone. Making, stones and 3% GST are added for each piece and shown on its page.'),
    state.rates.length
      ? el('dl', { className: 'rates-table' }, ...state.rates.map((r) => el('div', {},
        el('dt', {}, r.purity, el('small', {}, /^S/.test(r.purity) ? 'Silver' : 'Gold')),
        el('dd', {}, rupees(r.paise_per_gram), el('small', {}, ' a gram')))))
      : empty("Today's rates are not set yet", 'Please check back shortly, or call the showroom.'));
}

// ---- Cart and checkout ----

// Mirrors the server: delivery is free once the pre-GST value passes ₹10,000.
function totals(fulfillment) {
  const sum = (key) => state.cart.reduce((s, i) => s + (i.pricing?.[key] ?? 0) * i.quantity, 0);
  const delivery = fulfillment === 'pickup' || sum('base_price') > 1000000 ? 0 : 15000;
  return { base: sum('base_price'), gst: sum('gst'), delivery, total: sum('total_price') + delivery };
}

function summary(rows, fulfillment, ...footer) {
  const t = totals(fulfillment);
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
    summary([['Pieces before GST', rupees(totals().base)]], 'ship',
      el('a', { href: '#/checkout', className: 'btn wide' }, 'Go to checkout'),
      el('p', {}, "Prices follow today's gold rate until you pay."))));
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
  const needsPan = () => !state.shop.demo && totals(fulfillment).total >= 20000000 && !c.has_pan;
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
      const order = await api('/api/sf/checkout/init', { fulfillment, ...values });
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
    order.replaceChildren(state.shop.demo
      ? summary(rows, fulfillment, error, pay, el('p', {}, 'Trial order: no payment is taken and nothing will be sent. Use made-up details.'))
      : state.shop.online_payment
      ? summary(rows, fulfillment, error, pay, el('p', {}, 'You pay through Razorpay. The final amount is confirmed there.'))
      : summary(rows, fulfillment, el('p', { className: 'form-error' }, 'Online payment is not open yet.'),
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
const table = (heads, rows) => el('div', { className: 'table-wrap' }, el('table', {},
  el('thead', {}, el('tr', {}, ...heads.map((h) => el('th', { scope: 'col' }, h)))),
  el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((cell) => el('td', {}, cell)))))));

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
