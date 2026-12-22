const app = document.getElementById('app');
const $ = (id) => document.getElementById(id);

// The header picks up its frosted background only once the page has scrolled.
{
  const header = document.getElementById('site-header');
  window.addEventListener('scroll', () => header?.classList.toggle('scrolled', window.scrollY > 40), { passive: true });
}

// The collections menu slides in from the left at every screen size.
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  document.getElementById('menu-btn').setAttribute('aria-expanded', String(open));
}
document.getElementById('menu-btn').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
document.addEventListener('click', (e) => {
  if (!e.target.closest('#menu-btn') && (e.target.closest('#main-nav a') || !e.target.closest('#main-nav'))) setMenu(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });

const state = { customer: null, cart: [], rates: [] };

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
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

const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const dateStr = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function statusPill(s) {
  return el('span', { className: `status-pill status-${s}` }, s.replace('_', ' '));
}

function schemaProduct(p) {
  const s = document.createElement('script');
  s.type = 'application/ld+json';
  s.textContent = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Product',
    name: p.name, description: p.short_desc,
    image: p.media?.[0]?.url,
    offers: { '@type': 'Offer', priceCurrency: 'INR', price: ((p.pricing?.total_price ?? 0) / 100).toFixed(2), availability: 'https://schema.org/InStock' },
  });
  return s;
}

async function boot() {
  const shop = await api('/api/settings').catch(() => ({}));
  if (shop.shop_name) {
    document.title = `${shop.shop_name} — Online Store`;
    $('brand-name').textContent = shop.shop_name;
    const footerBrand = $('footer-brand');
    if (footerBrand) footerBrand.textContent = shop.shop_name;
    const footerAddress = $('footer-address');
    if (footerAddress) footerAddress.textContent = [shop.shop_address, shop.shop_phone].filter(Boolean).join(' · ');
  }
  const session = await api('/api/sf/me').catch(() => ({ customer: null }));
  state.customer = session.customer;
  await refreshRates();
  await refreshCart();
  route();
}

async function refreshRates() {
  const { rates } = await api('/api/sf/rates').catch(() => ({ rates: [] }));
  state.rates = rates;
  const gold22 = rates.find((r) => r.purity === '22K');
  const ticker = $('rate-ticker');
  if (gold22 && ticker) {
    ticker.textContent = `22K ${rupees(gold22.paise_per_gram)}/g`;
    ticker.removeAttribute('hidden');
  }
}

async function refreshCart() {
  const { items } = await api('/api/sf/cart').catch(() => ({ items: [] }));
  state.cart = items;
  const count = items.reduce((s, i) => s + i.quantity, 0);
  const badge = $('cart-count');
  if (badge) {
    badge.textContent = count;
    badge.hidden = count === 0;
  }
}

function toast(message) {
  document.querySelector('.toast')?.remove();
  const node = el('div', { className: 'toast', role: 'status' }, el('span', {}, message),
    el('a', { href: '#/cart', className: 'btn btn-gold btn-sm', onclick: () => node.remove() }, 'View cart'));
  document.body.append(node);
  setTimeout(() => node.remove(), 5000);
}

function setNavActive() {
  const hash = window.location.hash;
  document.querySelectorAll('#main-nav a').forEach((a) => {
    if (hash.startsWith(a.getAttribute('href').replace('/store/', ''))) {
      a.setAttribute('aria-current', 'page');
    } else {
      a.removeAttribute('aria-current');
    }
  });
}

function route() {
  const hash = window.location.hash.slice(1) || '/';
  const parts = hash.split('/').filter(Boolean);
  const [section, sub] = parts;
  setNavActive();
  // Only the home page has a photograph for the header to sit on.
  document.body.classList.toggle('home', !['collections', 'product', 'rates', 'cart', 'checkout', 'wishlist', 'account', 'schemes', 'appointment'].includes(section));
  if (!section || section === '') return renderHome();
  if (section === 'collections' && sub) return renderCollection(sub);
  if (section === 'product' && sub) return renderProduct(sub);
  if (section === 'rates') return renderRates();
  if (section === 'cart') return renderCart();
  if (section === 'checkout') return renderCheckout();
  if (section === 'wishlist') return renderWishlist();
  if (section === 'account') return renderAccount(sub);
  if (section === 'schemes') return renderSchemes();
  if (section === 'appointment') return renderAppointment();
  renderHome();
}

function rateBoard() {
  if (!state.rates.length) return null;
  return el('aside', { className: 'rate-board' },
    el('h2', {}, "Today's rates"),
    el('dl', {}, ...state.rates.slice(0, 4).map((r) => el('div', {},
      el('dt', {}, r.purity),
      el('dd', {}, rupees(r.paise_per_gram), el('small', {}, ' / gram'))))),
    el('p', {}, 'Making charges, stones and 3% GST are added per piece and shown before you pay.'));
}

const point = (title, detail) => el('li', {}, el('span', {}, el('b', {}, title), detail));
const step = (title, detail) => el('li', {}, el('b', {}, title), el('span', {}, detail));

// Line drawings for the collection row.
const ICONS = {
  gold: '<circle cx="24" cy="24" r="15"/><circle cx="24" cy="24" r="10.5"/>',
  diamond: '<path d="M14 11h20l8 10-18 18L6 21zM6 21h36M19 11l-3 10 8 18 8-18-3-10"/>',
  bridal: '<path d="M8 9c0 16 7 24 16 24s16-8 16-24M13 9c0 11 5 17 11 17s11-6 11-17"/><path d="m24 33 4 5-4 5-4-5z"/>',
  temple: '<circle cx="24" cy="10" r="4"/><path d="M24 14v5M13 34c0-9 5-15 11-15s11 6 11 15zM11 34h26M16 39h0M24 40h0M32 39h0"/>',
  'daily-wear': '<circle cx="24" cy="30" r="12"/><path d="m24 18-6-7 3-4h6l3 4z"/>',
  men: '<rect x="7" y="18" width="20" height="12" rx="6"/><rect x="21" y="18" width="20" height="12" rx="6"/>',
  kids: '<circle cx="24" cy="24" r="4"/><circle cx="24" cy="14" r="5"/><circle cx="33" cy="21" r="5"/><circle cx="30" cy="32" r="5"/><circle cx="18" cy="32" r="5"/><circle cx="15" cy="21" r="5"/>',
};
const icon = (slug) => el('span', { className: 'category-icon', innerHTML: `<svg viewBox="0 0 48 48" aria-hidden="true">${ICONS[slug] ?? ICONS.gold}</svg>` });

function hero() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  return el('section', { className: 'hero' },
    el('video', {
      className: 'hero-video', src: '/store/media/hero.mp4', poster: '/store/media/hero-poster.jpg',
      muted: true, loop: true, playsInline: true, preload: 'auto', 'aria-hidden': 'true', autoplay: !reduce,
    }),
    el('div', { className: 'hero-inner' },
      el('h1', {}, "Today's gold rate. The whole price, shown."),
      el('p', { className: 'hero-lede' }, 'BIS hallmarked gold and diamond jewellery, with metal, making, stones and GST listed for every piece.'),
      el('a', { href: '#/collections/gold', className: 'btn btn-accent btn-lg' }, 'Shop now')));
}

const tile = (slug, name, line) => el('a', { href: `#/collections/${slug}`, className: 'tile' },
  el('img', { src: `/store/img/collections/${slug}.svg`, alt: '', loading: 'lazy' }),
  el('span', { className: 'tile-text' }, el('b', {}, name), el('span', {}, line), el('u', {}, 'Shop now')));

// Featured and newest pieces share one grid, switched by two tabs.
function productTabs(featured, latest) {
  const grid = el('div', { className: 'product-grid' });
  const sets = [['New arrivals', latest], ['Featured', featured]].filter(([, list]) => list.length);
  if (!sets.length) return null;
  const tabs = sets.map(([label, list]) => el('button', { type: 'button', className: 'tab', onclick: (e) => show(e.currentTarget, list) }, label));
  function show(tab, list) {
    tabs.forEach((t) => t.setAttribute('aria-pressed', String(t === tab)));
    grid.replaceChildren(...list.slice(0, 8).map(productCard));
  }
  show(tabs[0], sets[0][1]);
  return el('section', { className: 'page home-section' },
    el('h2', { className: 'section-title' }, 'Our jewellery'),
    el('div', { className: 'tabs' }, ...tabs),
    grid);
}

async function renderHome() {
  app.replaceChildren();
  const [{ collections }, { products }] = await Promise.all([
    api('/api/sf/collections'),
    api('/api/sf/products').catch(() => ({ products: [] })),
  ]);
  const latest = [...products].sort((a, b) => b.id - a.id);

  app.replaceChildren(...[
    hero(),
    el('div', { className: 'tiles' },
      tile('bridal', 'Bridal', 'For the wedding day'),
      tile('temple', 'Temple', 'Traditional designs'),
      tile('daily-wear', 'Daily Wear', 'Light and everyday')),
    el('section', { className: 'categories' },
      el('h2', { className: 'section-title' }, 'Shop by collection'),
      el('div', { className: 'category-row' },
        ...collections.map((c) => el('a', { href: `#/collections/${c.slug}`, className: 'category' }, icon(c.slug), c.name)))),
    productTabs(products.filter((p) => p.featured), latest),
    el('section', { className: 'price-band' },
      el('div', { className: 'price-band-inner' },
        el('div', {},
          el('p', { className: 'hero-kicker', lang: 'ml' }, 'ഇന്നത്തെ വില'),
          el('h2', { className: 'section-title' }, 'How your price is built'),
          el('ol', { className: 'price-steps' },
            step('Metal', "Net weight at today's rate"),
            step('Making', 'Listed for each piece'),
            step('Stones', 'Only where the piece has them'),
            step('GST', '3%, included in the price you see'))),
        rateBoard())),
    el('section', { className: 'page' },
      el('div', { className: 'scheme-band' },
        el('div', {},
          el('h2', {}, 'Save for gold, month by month'),
          el('p', {}, 'Choose a monthly amount from ₹500, for up to 11 months, and pay online.')),
        el('a', { href: '#/schemes', className: 'btn btn-gold btn-lg' }, 'Start a savings scheme'))),
    el('div', { className: 'trust-strip' },
      el('ul', {},
        point('Free delivery over ₹10,000', 'Before GST. Insured courier, or pick up'),
        point('BIS hallmarked', 'Purity marked on the piece'),
        point('See it first', 'Showroom visit or video call'))),
  ].filter(Boolean));
}

async function renderCollection(collSlug) {
  app.replaceChildren(el('div', { className: 'page' }, el('p', { className: 'muted' }, 'Loading…')));
  const [{ products }, { collections }] = await Promise.all([
    api(`/api/sf/products?collection=${collSlug}`),
    api('/api/sf/collections'),
  ]);
  const col = collections.find((c) => c.slug === collSlug);
  const purities = [...new Set(products.map((p) => p.purity))];

  const filters = el('div', { className: 'filters' },
    el('span', { className: 'filter-label' }, 'Purity'),
    ...purities.map((p) => el('button', { className: 'filter-btn', onclick: () => renderFilteredCollection(collSlug, { purity: p }) }, p)),
    el('span', { className: 'filter-label', style: { marginLeft: '8px' } }, 'Metal'),
    ...['gold', 'silver', 'diamond'].map((m) => el('button', { className: 'filter-btn', onclick: () => renderFilteredCollection(collSlug, { metal: m }) }, m.charAt(0).toUpperCase() + m.slice(1))));

  app.replaceChildren(el('div', { className: 'page' },
    el('p', { className: 'section-label' }, 'Collections'),
    el('h1', { className: 'section-title' }, col?.name ?? collSlug),
    filters,
    products.length
      ? el('div', { className: 'product-grid' }, ...products.map(productCard))
      : el('div', { className: 'empty-state' },
        el('p', {}, 'Nothing from this collection is online yet. Ask to see it in the showroom or on a video call.'),
        el('a', { href: '#/appointment', className: 'btn btn-primary' }, 'Book a visit or video call'),
        el('a', { href: '#/collections/gold', className: 'btn btn-ghost' }, 'Shop gold jewellery'))));
}

async function renderFilteredCollection(collSlug, filters) {
  const params = new URLSearchParams({ collection: collSlug, ...filters });
  const { products } = await api(`/api/sf/products?${params}`);
  const grid = document.querySelector('.product-grid');
  if (grid) {
    grid.replaceChildren(...products.map(productCard));
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
  }
}

async function renderProduct(productSlug) {
  app.replaceChildren(el('div', { className: 'page' }, el('p', { className: 'muted' }, 'Loading…')));
  const { products } = await api('/api/sf/products');
  const p = products.find((x) => x.slug === productSlug);
  if (!p) { app.replaceChildren(el('div', { className: 'page' }, el('p', {}, 'Product not found.'))); return; }
  const full = await api(`/api/sf/products/${p.id}`);
  const pr = full.pricing;

  const images = full.media.filter((m) => m.kind === 'image');
  const video = full.media.find((m) => m.kind === 'video');
  const mainImg = el('img', { src: images[0]?.url ?? artFor(full), alt: full.name, loading: 'eager' });
  const mainWrap = el('div', { className: 'gallery-main' }, mainImg);

  const thumbs = el('div', { className: 'gallery-thumbs' },
    ...images.map((m, i) => {
      const btn = el('button', { className: i === 0 ? 'active' : '' },
        el('img', { src: m.url, alt: '', loading: 'lazy' }));
      btn.addEventListener('click', () => {
        mainImg.src = m.url;
        thumbs.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
      return btn;
    }),
    video && el('button', { onclick: () => {
      mainWrap.replaceChildren(el('video', { src: video.url, controls: true, style: { width: '100%', height: '100%', objectFit: 'cover' } }));
    } }, '▶ Video'));

  const breakdownRows = [
    pr.breakdown.metal && [pr.breakdown.metal, pr.metal],
    pr.breakdown.making && [pr.breakdown.making, pr.making],
    pr.stone && [pr.breakdown.stone, pr.stone],
    [pr.breakdown.gst, pr.gst],
  ].filter(Boolean);

  const priceBreakdown = el('details', { className: 'price-breakdown', open: true },
    el('summary', {}, `Price breakdown · ${rupees(pr.total_price)} total`),
    el('div', { className: 'breakdown-table' },
      ...breakdownRows.flatMap(([label, amount]) => [
        el('span', { className: 'label' }, label),
        el('span', { className: 'amount' }, rupees(amount)),
      ]),
      el('span', { className: 'total-label' }, 'Total (incl. GST)'),
      el('span', { className: 'total-amount' }, rupees(pr.total_price))));

  const badges = [
    full.purity && el('span', { className: 'badge' }, full.purity),
    full.bis_hallmark && el('span', { className: 'badge hallmark' }, 'BIS Hallmark'),
    full.huid && el('span', { className: 'badge' }, `HUID ${full.huid}`),
    full.diamond_cert && el('span', { className: 'badge cert' }, full.diamond_cert),
  ].filter(Boolean);

  const diamondBlock = full.diamond_carat > 0 && el('div', { className: 'diamond-block' },
    el('h3', {}, 'Diamond Details'),
    el('div', { className: 'diamond-specs' },
      el('div', { className: 'diamond-spec' }, el('span', {}, 'Carat'), el('b', {}, `${full.diamond_carat} ct`)),
      full.diamond_colour && el('div', { className: 'diamond-spec' }, el('span', {}, 'Colour'), el('b', {}, full.diamond_colour)),
      full.diamond_clarity && el('div', { className: 'diamond-spec' }, el('span', {}, 'Clarity'), el('b', {}, full.diamond_clarity)),
      full.diamond_cert && el('div', { className: 'diamond-spec' }, el('span', {}, 'Certificate'), el('b', {}, full.diamond_cert))),
    full.diamond_cert_url && el('a', { href: full.diamond_cert_url, target: '_blank', rel: 'noopener noreferrer', className: 'btn btn-ghost btn-sm', style: { display: 'inline-flex', marginTop: '10px' } }, `View ${full.diamond_cert} certificate ↗`));

  const addCartBtn = el('button', { className: 'btn btn-primary btn-lg', onclick: async () => {
    addCartBtn.disabled = true;
    await api('/api/sf/cart', { productId: full.id });
    await refreshCart();
    addCartBtn.textContent = '✓ Added to cart';
    toast(`${full.name} is in your cart`);
    setTimeout(() => { addCartBtn.textContent = 'Add to cart'; addCartBtn.disabled = false; }, 2000);
  } }, 'Add to cart');

  const wishBtn = el('button', { className: 'btn btn-ghost', onclick: async () => {
    if (!state.customer) { window.location.hash = '#/account'; return; }
    await api(`/api/sf/wishlist/${full.id}`, {});
    wishBtn.textContent = '♥ Saved';
  } }, '♡ Save');

  app.replaceChildren(
    el('div', { className: 'page' },
      el('a', { href: '#/', className: 'back-link' }, '← All jewellery'),
      el('div', { className: 'product-detail' },
        el('div', { className: 'product-gallery' }, mainWrap, thumbs),
        el('div', { className: 'product-info' },
          badges.length && el('div', { className: 'product-badges' }, ...badges),
          el('h1', {}, full.name),
          el('p', { className: 'product-short-desc' }, full.short_desc),
          el('div', { className: 'product-price' }, rupees(pr.total_price)),
          el('p', { className: 'product-price-gst' }, 'Includes 3% GST · Price updates with live gold rates'),
          priceBreakdown,
          diamondBlock,
          el('div', { className: 'detail-actions' }, addCartBtn, wishBtn,
            el('a', { href: '#/appointment', className: 'btn btn-ghost' }, 'Try in-store')),
          full.full_desc && el('div', { className: 'product-desc-section' },
            el('h3', {}, 'About this piece'),
            el('p', {}, full.full_desc))))),
    schemaProduct(full));
}

// Illustrations stand in until a photograph is added.
function artFor(p) {
  const n = (p.name || '').toLowerCase();
  const kind = /ring/.test(n) ? 'ring'
    : /necklace|haram|mala|choker/.test(n) ? 'necklace'
    : /bangle|kada|bracelet/.test(n) ? 'bangle'
    : /earring|stud|jhumka|jhumki/.test(n) ? 'earring'
    : /chain/.test(n) ? 'chain' : 'pendant';
  return `/store/img/products/${kind}.svg`;
}

function productCard(p) {
  const img = p.media?.[0]?.url || artFor(p);
  const addBtn = el('button', { className: 'btn btn-primary btn-sm', onclick: async (e) => {
    e.preventDefault();
    addBtn.disabled = true;
    await api('/api/sf/cart', { productId: p.id });
    await refreshCart();
    addBtn.textContent = '✓ Added';
    toast(`${p.name} is in your cart`);
    setTimeout(() => { addBtn.textContent = 'Add to cart'; addBtn.disabled = false; }, 1500);
  } }, 'Add to cart');

  const second = p.media?.[1]?.url;
  return el('div', { className: 'product-card' },
    el('a', { href: `#/product/${p.slug}`, className: 'product-card-img' },
      el('img', { src: img, alt: p.name, loading: 'lazy' }),
      second ? el('img', { src: second, alt: '', className: 'img-alt', loading: 'lazy' }) : null),
    el('div', { className: 'product-card-body' },
      el('a', { href: `#/product/${p.slug}`, className: 'product-card-name' }, p.name),
      el('p', { className: 'product-card-meta' }, `${p.purity} · ${Number(p.net_weight).toFixed(2)} g`),
      el('div', { className: 'product-card-price' },
        p.pricing ? rupees(p.pricing.total_price) : '—',
        el('small', {}, 'incl. GST')),
      el('div', { className: 'product-card-actions' }, addBtn)));
}

async function renderRates() {
  const { rates } = await api('/api/sf/rates');
  app.replaceChildren(el('div', { className: 'page' },
    el('p', { className: 'section-label' }, 'Metal rates'),
    el('h1', { className: 'section-title' }, "Today's Rates"),
    el('div', { className: 'rate-grid' },
      ...rates.map((r) => el('div', { className: 'rate-card' },
        el('p', { className: 'rate-purity' }, r.purity),
        el('p', { className: 'rate-price' }, rupees(r.paise_per_gram)),
        el('p', { className: 'rate-unit' }, 'per gram')))),
    el('p', { className: 'muted', style: { fontSize: '13px', marginTop: '16px' } }, 'Rates shown before making charges. Final price includes making, stone, and 3% GST — shown on each product page.')));
}

async function renderCart() {
  await refreshCart();
  app.replaceChildren();
  if (!state.cart.length) {
    app.append(el('div', { className: 'page' },
      el('h1', { className: 'section-title' }, 'Your Cart'),
      el('div', { className: 'empty-state' },
        el('p', {}, 'Your cart is empty.'),
        el('a', { href: '#/', className: 'btn btn-primary', style: { marginTop: '12px' } }, 'Start shopping'))));
    return;
  }
  const subtotal = state.cart.reduce((s, i) => s + (i.pricing?.total_price ?? 0) * i.quantity, 0);
  const shipping = subtotal >= 1000000 ? 0 : 15000;

  const items = el('div', { className: 'cart-items' },
    ...state.cart.map((i) => el('div', { className: 'cart-item' },
      el('div', { className: 'cart-item-img' },
        i.media?.[0]?.url ? el('img', { src: i.media[0].url, alt: i.name, loading: 'lazy' }) : null),
      el('div', { className: 'cart-item-body' },
        el('p', { className: 'cart-item-name' }, i.name),
        el('p', { className: 'cart-item-meta' }, `${i.purity} · ${Number(i.net_weight).toFixed(2)} g`),
        el('p', { className: 'cart-item-price' }, rupees((i.pricing?.total_price ?? 0) * i.quantity))),
      el('button', { className: 'cart-remove', title: 'Remove', onclick: async () => {
        await api(`/api/sf/cart/${i.id}/remove`, {});
        await renderCart();
      } }, '×'))));

  const summary = el('div', { className: 'order-summary' },
    el('h2', {}, 'Order summary'),
    el('div', { className: 'summary-rows' },
      el('div', { className: 'summary-row' }, el('span', { className: 'label' }, 'Subtotal'), el('span', { className: 'value' }, rupees(subtotal))),
      el('div', { className: 'summary-row' }, el('span', { className: 'label' }, 'Shipping'), el('span', { className: 'value' }, shipping === 0 ? 'Free' : rupees(shipping)))),
    el('div', { className: 'summary-divider' }),
    el('div', { className: 'summary-total' }, el('span', {}, 'Total'), el('span', { className: 'value' }, rupees(subtotal + shipping))),
    el('a', { href: '#/checkout', className: 'btn btn-primary btn-wide', style: { marginTop: '16px', textAlign: 'center' } }, 'Proceed to checkout'));

  app.append(el('div', { className: 'page' },
    el('h1', { className: 'section-title' }, 'Your Cart'),
    el('div', { className: 'cart-layout' }, items, summary)));
}

async function renderCheckout() {
  if (!state.customer) { window.location.hash = '#/account?next=checkout'; return; }
  await refreshCart();
  if (!state.cart.length) { window.location.hash = '#/cart'; return; }
  const c = state.customer;

  const pincodeInput = el('input', { className: 'form-input', placeholder: '6-digit pincode', maxLength: '6', inputmode: 'numeric', value: c.pincode ?? '' });
  const pincodeStatus = el('p', { className: 'pincode-status' });
  pincodeInput.addEventListener('blur', async () => {
    if (pincodeInput.value.length === 6) {
      const { serviceable, courier } = await api(`/api/sf/pincode?pincode=${pincodeInput.value}`).catch(() => ({}));
      pincodeStatus.className = `pincode-status ${serviceable ? 'pincode-ok' : 'pincode-fail'}`;
      pincodeStatus.textContent = serviceable ? `✓ Delivery via ${courier}` : '✗ Not serviceable in this area';
    }
  });

  const orderError = el('p', { className: 'form-error' });
  const placeBtn = el('button', { className: 'btn btn-primary btn-wide btn-lg', onclick: async () => {
    placeBtn.disabled = true;
    orderError.textContent = '';
    try {
      const fulfillment = document.querySelector('[name=fulfillment]:checked')?.value ?? 'ship';
      const result = await api('/api/sf/checkout/init', {
        fulfillment,
        ship_name: document.querySelector('[name=ship_name]')?.value,
        ship_phone: document.querySelector('[name=ship_phone]')?.value,
        ship_line: document.querySelector('[name=ship_line]')?.value,
        ship_city: document.querySelector('[name=ship_city]')?.value,
        ship_state: document.querySelector('[name=ship_state]')?.value,
        pincode: pincodeInput.value,
      });
      openRazorpay(result);
    } catch (e) {
      orderError.textContent = e.message;
      placeBtn.disabled = false;
    }
  } }, 'Pay securely with Razorpay');

  const subtotal = state.cart.reduce((s, i) => s + (i.pricing?.total_price ?? 0) * i.quantity, 0);
  const shipping = subtotal >= 1000000 ? 0 : 15000;

  const leftPane = el('div', {},
    el('div', { className: 'checkout-card' },
      el('h2', {}, 'Fulfillment'),
      el('div', { className: 'fulfillment-options' },
        el('label', { className: 'fulfillment-option' }, el('input', { type: 'radio', name: 'fulfillment', value: 'ship', checked: true }), el('div', {}, el('b', { style: { fontSize: '13px' } }, 'Home delivery'), el('p', { style: { fontSize: '12px', color: 'var(--ink-3)', marginTop: '2px' } }, 'Insured courier'))),
        el('label', { className: 'fulfillment-option' }, el('input', { type: 'radio', name: 'fulfillment', value: 'pickup' }), el('div', {}, el('b', { style: { fontSize: '13px' } }, 'Pick up'), el('p', { style: { fontSize: '12px', color: 'var(--ink-3)', marginTop: '2px' } }, 'Thrissur showroom'))))),
    el('div', { className: 'checkout-card' },
      el('h2', {}, 'Delivery address'),
      el('div', { className: 'form-row', style: { marginBottom: '12px' } },
        el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Full name'), el('input', { className: 'form-input', name: 'ship_name', value: c.name ?? '' })),
        el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Phone'), el('input', { className: 'form-input', name: 'ship_phone', value: c.phone ?? '', inputmode: 'tel' }))),
      el('div', { className: 'form-group', style: { marginBottom: '12px' } }, el('span', { className: 'form-label' }, 'Address'), el('input', { className: 'form-input', name: 'ship_line', value: c.address_line ?? '' })),
      el('div', { className: 'form-row', style: { marginBottom: '12px' } },
        el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'City'), el('input', { className: 'form-input', name: 'ship_city', value: c.city ?? '' })),
        el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'State'), el('input', { className: 'form-input', name: 'ship_state', value: c.state ?? '' }))),
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Pincode'), pincodeInput, pincodeStatus)));

  const summary = el('div', { className: 'order-summary' },
    el('h2', {}, 'Order summary'),
    el('div', { className: 'summary-rows' },
      ...state.cart.map((i) => el('div', { className: 'summary-row' },
        el('span', { className: 'label' }, `${i.name} ×${i.quantity}`),
        el('span', { className: 'value' }, rupees((i.pricing?.total_price ?? 0) * i.quantity)))),
      el('div', { className: 'summary-row' }, el('span', { className: 'label' }, 'Shipping'), el('span', { className: 'value' }, shipping === 0 ? 'Free' : rupees(shipping)))),
    el('div', { className: 'summary-divider' }),
    el('div', { className: 'summary-total' }, el('span', {}, 'Total'), el('span', { className: 'value' }, rupees(subtotal + shipping))),
    el('p', { className: 'muted', style: { fontSize: '12px', marginTop: '8px', marginBottom: '16px' } }, 'Final price confirmed at payment'),
    orderError, placeBtn);

  app.replaceChildren(el('div', { className: 'page' },
    el('h1', { className: 'section-title' }, 'Checkout'),
    el('div', { className: 'checkout-layout' }, leftPane, summary)));
}

function openRazorpay(result) {
  const opts = {
    ...result.checkout,
    handler: async (response) => {
      await api('/api/sf/checkout/confirm', { orderId: result.orderId, ...response });
      window.location.hash = '#/account/orders';
    },
  };
  if (window.Razorpay) {
    new window.Razorpay(opts).open();
  } else {
    const s = el('script', { src: 'https://checkout.razorpay.com/v1/checkout.js' });
    s.addEventListener('load', () => new window.Razorpay(opts).open());
    document.head.append(s);
  }
}

async function renderWishlist() {
  if (!state.customer) { window.location.hash = '#/account'; return; }
  const { wishlist } = await api('/api/sf/wishlist').catch(() => ({ wishlist: [] }));
  app.replaceChildren(el('div', { className: 'page' },
    el('h1', { className: 'section-title' }, 'Wishlist'),
    wishlist.length
      ? el('div', { className: 'product-grid' }, ...wishlist.map(productCard))
      : el('div', { className: 'empty-state' }, el('p', {}, 'No saved pieces. Tap ♡ on any product to save it.'))));
}

async function renderAccount(section = 'profile') {
  if (!state.customer) { renderLogin(); return; }
  const navItems = [['profile', 'Profile'], ['orders', 'Orders'], ['schemes', 'Gold schemes'], ['appointments', 'Appointments']];
  const nav = el('nav', { className: 'account-nav' },
    ...navItems.map(([key, label]) => el('a', { href: `#/account/${key}`, className: section === key ? 'active' : '' }, label)),
    el('button', { className: 'sign-out-btn', onclick: async () => {
      await api('/api/sf/logout', {}).catch(() => {});
      state.customer = null;
      window.location.hash = '#/';
    } }, 'Sign out'));

  let panel;
  if (section === 'orders') panel = await ordersPanel();
  else if (section === 'schemes') panel = await schemesPanel();
  else if (section === 'appointments') panel = await appointmentsPanel();
  else panel = await profilePanel();

  app.replaceChildren(el('div', { className: 'page' },
    el('p', { className: 'section-label' }, state.customer.name || 'Account'),
    el('h1', { className: 'section-title' }, 'My Account'),
    el('div', { className: 'account-layout' }, nav, panel)));
}

async function profilePanel() {
  const c = state.customer;
  const saved = el('p', { style: { fontSize: '13px', color: 'var(--success)', marginTop: '8px' } });
  const inputs = {
    name: el('input', { className: 'form-input', value: c.name ?? '' }),
    email: el('input', { className: 'form-input', type: 'email', value: c.email ?? '' }),
    pan: el('input', { className: 'form-input', value: c.pan ?? '', maxLength: '10' }),
    address_line: el('input', { className: 'form-input', value: c.address_line ?? '' }),
    city: el('input', { className: 'form-input', value: c.city ?? '' }),
    state: el('input', { className: 'form-input', value: c.state ?? '' }),
    pincode: el('input', { className: 'form-input', value: c.pincode ?? '', maxLength: '6' }),
  };
  const waOpt = el('input', { type: 'checkbox', checked: !!c.whatsapp_opt_in });
  const emailOpt = el('input', { type: 'checkbox', checked: !!c.email_opt_in });

  return el('div', { className: 'account-panel' },
    el('h2', { className: 'panel-title' }, 'Profile'),
    el('div', { className: 'form-row', style: { marginBottom: '12px' } },
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Full name'), inputs.name),
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Email'), inputs.email)),
    el('div', { className: 'form-row', style: { marginBottom: '12px' } },
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'PAN'), inputs.pan),
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Phone (read-only)'), el('input', { className: 'form-input', value: c.phone, disabled: true }))),
    el('div', { className: 'form-group', style: { marginBottom: '12px' } }, el('span', { className: 'form-label' }, 'Address'), inputs.address_line),
    el('div', { className: 'form-row', style: { marginBottom: '16px' } },
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'City'), inputs.city),
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'State'), inputs.state),
      el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Pincode'), inputs.pincode)),
    el('div', { style: { display: 'flex', gap: '20px', marginBottom: '16px', flexWrap: 'wrap' } },
      el('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' } }, waOpt, 'WhatsApp alerts'),
      el('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', cursor: 'pointer' } }, emailOpt, 'Email notifications')),
    saved,
    el('button', { className: 'btn btn-primary', onclick: async () => {
      const updated = await api('/api/sf/me', {
        name: inputs.name.value, email: inputs.email.value, pan: inputs.pan.value,
        address_line: inputs.address_line.value, city: inputs.city.value,
        state: inputs.state.value, pincode: inputs.pincode.value,
        whatsapp_opt_in: waOpt.checked, email_opt_in: emailOpt.checked,
      });
      state.customer = updated.customer;
      saved.textContent = 'Saved.';
      setTimeout(() => { saved.textContent = ''; }, 2000);
    } }, 'Save changes'));
}

async function ordersPanel() {
  const { orders } = await api('/api/sf/orders').catch(() => ({ orders: [] }));
  if (!orders.length) return el('div', { className: 'account-panel' }, el('div', { className: 'empty-state' }, el('p', {}, 'No orders yet.')));
  return el('div', { className: 'account-panel' },
    el('h2', { className: 'panel-title' }, 'Order history'),
    el('table', { className: 'data-table' },
      el('thead', {}, el('tr', {},
        el('th', {}, 'Order'), el('th', {}, 'Date'), el('th', {}, 'Total'), el('th', {}, 'Status'), el('th', {}, 'Tracking'))),
      el('tbody', {}, ...orders.map((o) => el('tr', {},
        el('td', {}, el('b', {}, o.number)),
        el('td', {}, dateStr(o.created_at)),
        el('td', { style: { fontVariantNumeric: 'tabular-nums' } }, rupees(o.total)),
        el('td', {}, statusPill(o.status)),
        el('td', {}, o.tracking_id || el('span', { className: 'muted' }, '—')))))));
}

async function schemesPanel() {
  const { schemes } = await api('/api/sf/schemes').catch(() => ({ schemes: [] }));
  return el('div', { className: 'account-panel' },
    el('h2', { className: 'panel-title' }, 'Gold Savings Schemes'),
    ...schemes.map((s) => {
      const pct = Math.min(100, Math.round((s.count / s.months) * 100));
      return el('div', { className: 'scheme-card' },
        el('div', { className: 'scheme-header' },
          el('div', {}, el('p', { className: 'scheme-number' }, s.number), el('p', { className: 'scheme-amount' }, `₹${(s.monthly / 100).toLocaleString('en-IN')}/month × ${s.months} months`)),
          statusPill(s.status)),
        el('div', { className: 'scheme-progress-wrap' },
          el('div', { className: 'scheme-progress-label' }, el('span', {}, `${s.count} of ${s.months} instalments`), el('span', {}, rupees(s.paid))),
          el('div', { className: 'scheme-progress' }, el('div', { className: 'scheme-progress-bar', style: { width: `${pct}%` } }))),
        s.installments.length && el('table', { className: 'data-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Amount'), el('th', {}, 'Payment ID'))),
          el('tbody', {}, ...s.installments.map((i) => el('tr', {},
            el('td', {}, dateStr(i.created_at)),
            el('td', { style: { fontVariantNumeric: 'tabular-nums' } }, rupees(i.amount)),
            el('td', {}, el('span', { className: 'muted', style: { fontSize: '11px' } }, i.razorpay_payment_id || '—')))))));
    }),
    el('a', { href: '#/schemes', className: 'btn btn-secondary btn-sm', style: { marginTop: '8px' } }, '+ Enrol in a new scheme'));
}

async function appointmentsPanel() {
  const { appointments } = await api('/api/sf/appointments').catch(() => ({ appointments: [] }));
  return el('div', { className: 'account-panel' },
    el('h2', { className: 'panel-title' }, 'Appointments'),
    appointments.length
      ? el('table', { className: 'data-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Type'), el('th', {}, 'When'), el('th', {}, 'Status'))),
          el('tbody', {}, ...appointments.map((a) => el('tr', {},
            el('td', {}, a.kind === 'video_call' ? 'Video call' : 'In-store visit'),
            el('td', {}, new Date(a.scheduled_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })),
            el('td', {}, statusPill(a.status))))))
      : el('div', { className: 'empty-state' }, el('p', {}, 'No appointments booked.')),
    el('a', { href: '#/appointment', className: 'btn btn-secondary btn-sm', style: { marginTop: '12px' } }, 'Book appointment'));
}

function renderLogin() {
  const phoneInput = el('input', { className: 'form-input', type: 'tel', placeholder: '10-digit mobile number', maxLength: '15', inputmode: 'numeric' });
  const codeInput = el('input', { className: 'form-input', type: 'text', placeholder: 'Enter 6-digit OTP', maxLength: '6', inputmode: 'numeric' });
  const errorEl = el('p', { className: 'form-error' });
  const codeGroup = el('div', { className: 'form-group', hidden: true }, el('span', { className: 'form-label' }, 'OTP'), codeInput);

  const sendBtn = el('button', { className: 'btn btn-primary btn-wide', onclick: async () => {
    errorEl.textContent = '';
    sendBtn.disabled = true;
    try {
      await api('/api/sf/otp/send', { phone: phoneInput.value.trim() });
      codeGroup.removeAttribute('hidden');
      verifyBtn.removeAttribute('hidden');
      sendBtn.textContent = 'Resend OTP';
    } catch (e) {
      errorEl.textContent = e.message;
    } finally {
      sendBtn.disabled = false;
    }
  } }, 'Send OTP');

  const verifyBtn = el('button', { className: 'btn btn-primary btn-wide', hidden: true, style: { marginTop: '8px' }, onclick: async () => {
    errorEl.textContent = '';
    verifyBtn.disabled = true;
    try {
      const { customer } = await api('/api/sf/otp/verify', { phone: phoneInput.value.trim(), code: codeInput.value.trim() });
      state.customer = customer;
      window.location.hash = '#/account';
    } catch (e) {
      errorEl.textContent = e.message;
      verifyBtn.disabled = false;
    }
  } }, 'Verify & sign in');

  app.replaceChildren(el('div', { className: 'auth-wrap' },
    el('div', { className: 'auth-card' },
      el('h2', {}, 'Sign in'),
      el('p', {}, 'Enter your mobile number. We\'ll send a one-time password via WhatsApp.'),
      el('div', { className: 'form-group', style: { marginBottom: '12px' } }, el('span', { className: 'form-label' }, 'Mobile number'), phoneInput),
      codeGroup,
      errorEl, sendBtn, verifyBtn)));
}

async function renderSchemes() {
  if (!state.customer) { renderLogin(); return; }
  const { rates } = await api('/api/sf/rates').catch(() => ({ rates: [] }));
  const gold22 = rates.find((r) => r.purity === '22K');
  const errorEl = el('p', { className: 'form-error' });
  const monthlyInput = el('input', { className: 'form-input', type: 'number', min: '500', placeholder: '5000', inputmode: 'numeric' });
  const monthsInput = el('input', { className: 'form-input', type: 'number', min: '1', max: '11', value: '11' });

  app.replaceChildren(el('div', { className: 'page' },
    el('p', { className: 'section-label' }, 'Services'),
    el('h1', { className: 'section-title' }, 'Gold Savings Scheme'),
    gold22 && el('div', { className: 'notice notice-gold', style: { marginBottom: '20px' } }, `22K rate today: ₹${(gold22.paise_per_gram / 100).toFixed(0)}/g`),
    el('div', { className: 'checkout-card', style: { maxWidth: '480px' } },
      el('h2', {}, 'Enrol'),
      el('div', { className: 'form-row', style: { marginBottom: '12px' } },
        el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Monthly amount ₹'), monthlyInput),
        el('div', { className: 'form-group' }, el('span', { className: 'form-label' }, 'Duration (up to 11 months)'), monthsInput)),
      errorEl,
      el('button', { className: 'btn btn-primary', onclick: async () => {
        errorEl.textContent = '';
        const monthly = Number(monthlyInput.value);
        if (!monthly || monthly < 500) { errorEl.textContent = 'Enter a valid monthly amount (min ₹500)'; return; }
        try {
          const result = await api('/api/sf/schemes', { monthly, months: Number(monthsInput.value), bonus: 0 });
          openRazorpay({ ...result, orderId: result.schemeId, checkout: { ...result.checkout, description: 'Gold savings scheme — first instalment' } });
        } catch (e) {
          errorEl.textContent = e.message;
        }
      } }, 'Pay first instalment & enrol'))));
}

async function renderAppointment() {
  if (!state.customer) { renderLogin(); return; }
  let selectedSlot = null;
  let selectedKind = 'in_store';
  const today = new Date();
  const slots = [];
  for (let d = 1; d <= 10; d++) {
    const dt = new Date(today.getTime() + d * 86400000);
    const dateKey = dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    ['11:00', '12:00', '15:00', '16:00', '17:00'].forEach((t) => slots.push({ dateKey, time: t, label: `${dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} ${t}` }));
  }

  const slotGrid = el('div', { className: 'appt-slots', style: { marginBottom: '20px' } },
    ...slots.slice(0, 15).map((s) => {
      const btn = el('button', { className: 'appt-slot', onclick: () => {
        selectedSlot = `${s.dateKey}T${s.time}:00`;
        slotGrid.querySelectorAll('.appt-slot').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
      } }, s.label);
      return btn;
    }));

  const errorEl = el('p', { className: 'form-error' });
  const noteInput = el('input', { className: 'form-input', placeholder: 'e.g. Looking for bridal necklace set' });

  app.replaceChildren(el('div', { className: 'page' },
    el('p', { className: 'section-label' }, 'Services'),
    el('h1', { className: 'section-title' }, 'Book an Appointment'),
    el('div', { className: 'checkout-card', style: { maxWidth: '600px' } },
      el('h2', {}, 'Type'),
      el('div', { className: 'fulfillment-options', style: { marginBottom: '20px' } },
        el('label', { className: 'fulfillment-option' }, el('input', { type: 'radio', name: 'appt-kind', value: 'in_store', checked: true, onchange: () => { selectedKind = 'in_store'; } }), el('div', {}, el('b', { style: { fontSize: '13px' } }, 'Visit showroom'), el('p', { style: { fontSize: '12px', color: 'var(--ink-3)', marginTop: '2px' } }, 'Thrissur, Kerala'))),
        el('label', { className: 'fulfillment-option' }, el('input', { type: 'radio', name: 'appt-kind', value: 'video_call', onchange: () => { selectedKind = 'video_call'; } }), el('div', {}, el('b', { style: { fontSize: '13px' } }, 'Video call'), el('p', { style: { fontSize: '12px', color: 'var(--ink-3)', marginTop: '2px' } }, 'Google Meet or WhatsApp')))),
      el('h2', {}, 'Choose a slot'),
      slotGrid,
      el('div', { className: 'form-group', style: { marginBottom: '16px' } }, el('span', { className: 'form-label' }, 'Note (optional)'), noteInput),
      errorEl,
      el('button', { className: 'btn btn-primary', onclick: async () => {
        if (!selectedSlot) { errorEl.textContent = 'Select a time slot'; return; }
        await api('/api/sf/appointments', { kind: selectedKind, scheduledAt: selectedSlot, note: noteInput.value });
        window.location.hash = '#/account/appointments';
      } }, 'Confirm appointment'))));
}

// Search overlay
$('search-btn').addEventListener('click', () => { $('search-bar').removeAttribute('hidden'); $('search-input').focus(); });
$('search-close').addEventListener('click', () => { $('search-bar').setAttribute('hidden', ''); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('search-bar').setAttribute('hidden', ''); });
$('search-input').addEventListener('input', async () => {
  const q = $('search-input').value.trim().toLowerCase();
  const results = $('search-results');
  if (!q || q.length < 2) { results.replaceChildren(); return; }
  const { products } = await api('/api/sf/products').catch(() => ({ products: [] }));
  const matches = products.filter((p) => `${p.name} ${p.purity} ${p.occasion}`.toLowerCase().includes(q)).slice(0, 8);
  results.replaceChildren(...(matches.length
    ? matches.map((p) => el('a', {
        href: `#/product/${p.slug}`,
        className: 'search-result',
        onclick: () => { $('search-bar').setAttribute('hidden', ''); },
      },
      el('div', {},
        el('p', { className: 'search-result-name' }, p.name),
        el('p', { className: 'search-result-meta' }, `${p.purity} · ${Number(p.net_weight).toFixed(2)} g`)),
      el('span', { className: 'search-result-price' }, p.pricing ? rupees(p.pricing.total_price) : '—')))
    : [el('p', { style: { padding: '16px', color: 'var(--ink-4)', fontSize: '13px' } }, 'No results found')]));
});

window.addEventListener('hashchange', () => {
  window.scrollTo({ top: 0, behavior: 'instant' });
  route();
});
boot();
