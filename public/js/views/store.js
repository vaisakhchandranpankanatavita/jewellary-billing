// The online store: pieces and their photos, delivery areas, and orders paid on the website.
import {
  el, api, show, heading, panel, table, searchable, status, action, button, fields, formDialog, toast,
  purityLabel, PURITIES, rupees, when, staleRates, emptyState, sku,
} from '../ui.js';

const photo = (url, alt = '') => el('img', { className: 'thumb', src: url, alt });
const makingText = (p) => (p.making_type === 'percent' ? `${p.making_value}%`
  : `${rupees(p.making_value * 100)}${p.making_type === 'per_gram' ? '/g' : ''}`);

// Shrinks a photo before it is sent, and puts see-through pictures on the store's own background colour.
async function readPhoto(file) {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error(`${file.name} could not be opened. Use a JPG, PNG or WebP photo.`);
  });
  const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height));
  const canvas = el('canvas', { className: 'thumb large' });
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#F4F2EF';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.86); });
  return { node: canvas, blob };
}

async function sendPhoto(productId, blob) {
  const response = await fetch(`/api/sf/admin/products/${productId}/photos`, {
    method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'A photo could not be saved. Try again.');
  return data.id;
}

// The first photo is the one shown in the store's lists.
function photoPicker(media) {
  const photos = media.map((m) => ({ id: m.id, node: el('img', { className: 'thumb large', src: m.url, alt: '' }) }));
  const grid = el('div', { className: 'photo-grid' });
  const error = el('p', { className: 'form-error', role: 'alert' });
  const draw = () => grid.replaceChildren(...photos.map((p, i) => el('figure', {}, p.node,
    el('figcaption', { className: 'row' },
      i === 0 ? el('span', { className: 'muted' }, 'Main photo')
        : action('Make main', () => { photos.unshift(...photos.splice(i, 1)); draw(); }),
      action('Remove', () => { photos.splice(i, 1); draw(); })))));
  let reading = Promise.resolve();
  const addAll = async (files) => {
    error.textContent = '';
    for (const file of files) {
      if (photos.length >= 10) { error.textContent = 'A piece can have up to 10 photos.'; break; }
      try { photos.push(await readPhoto(file)); } catch (problem) { error.textContent = problem.message; }
    }
    draw();
  };
  const input = el('input', { type: 'file', accept: 'image/*', multiple: true, onchange: () => {
    const files = [...input.files];
    input.value = '';
    reading = reading.then(() => addAll(files));
  } });
  draw();
  return {
    node: el('div', { className: 'stack' }, grid, el('label', {}, el('span', {}, 'Add photos'), input), error),
    async save(productId) {
      await reading;
      // Each photo keeps its number once sent, so trying again never sends it twice.
      for (const p of photos) p.id ??= await sendPhoto(productId, p.blob);
      await api(`/api/sf/admin/products/${productId}/photos/arrange`, { ids: photos.map((p) => p.id) });
    },
  };
}

const tick = (name, value, label, checked) => el('label', { className: 'tick' },
  el('input', { type: 'checkbox', name, value, checked }), el('span', {}, label));

async function editProduct(product, { collections, items, used }) {
  const p = product ?? { media: [], collection_ids: [], active: 1, metal: 'gold', purity: '22K', making_type: 'percent', stone_value: 0 };
  let { id } = p;
  const picker = photoPicker(p.media);
  const free = items.filter((i) => i.id === p.item_id || !used.has(i.id));
  // A linked item that was sold is no longer in the stock list, but the link must survive an edit.
  if (p.item_id && !free.some((i) => i.id === p.item_id)) free.unshift({ id: p.item_id, tag: p.item_tag, name: p.item_status });

  const details = fields([
    { name: 'itemId', label: 'Stock item (only for a one-off piece)', full: true, value: p.item_id ?? '',
      options: [['', 'Not linked, can be sold more than once'], ...free.map((i) => [i.id, `${i.tag}, ${i.name}`])] },
    { name: 'name', label: 'Name', required: true, maxLength: 200, value: p.name, full: true },
    { name: 'shortDesc', label: 'One-line description', maxLength: 200, value: p.short_desc, full: true },
    { name: 'fullDesc', label: 'More details', type: 'textarea', maxLength: 5000, value: p.full_desc, full: true },
  ]);
  const price = fields([
    { name: 'metal', label: 'Type', value: p.metal, options: [['gold', 'Gold'], ['diamond', 'Diamond or stones in gold'], ['silver', 'Silver']] },
    { name: 'purity', label: 'Purity', value: p.purity, options: PURITIES.map((x) => [x, purityLabel(x)]) },
    { name: 'netWeight', label: 'Net metal weight g', type: 'number', required: true, value: p.net_weight },
    { name: 'grossWeight', label: 'Gross weight g', type: 'number', value: p.gross_weight },
    { name: 'makingType', label: 'Making charge type', value: p.making_type,
      options: [['percent', '% of metal value'], ['per_gram', '₹ per gram'], ['flat', 'Fixed ₹']] },
    { name: 'makingValue', label: 'Making charge', type: 'number', value: p.making_value },
    { name: 'stoneValue', label: 'Stone price ₹', type: 'number', value: p.stone_value / 100 },
    { name: 'diamondCarat', label: 'Diamond carat', type: 'number', value: p.diamond_carat || '' },
    { name: 'diamondColour', label: 'Diamond colour', maxLength: 10, value: p.diamond_colour },
    { name: 'diamondClarity', label: 'Diamond clarity', maxLength: 10, value: p.diamond_clarity },
    { name: 'diamondCert', label: 'Certificate', maxLength: 10, placeholder: 'IGI, GIA', value: p.diamond_cert },
    { name: 'huid', label: 'HUID (hallmark)', maxLength: 6, value: p.huid },
  ]);
  const input = (name) => form.elements[name];
  const group = (title, ...content) => el('section', { className: 'stack' }, el('h3', {}, title), content);

  const form = formDialog(product ? `Edit ${p.name}` : 'Add a piece to the store', el('div', { className: 'stack' },
    group('Photos', picker.node),
    group('Piece', details),
    group('Price', el('p', { className: 'muted' }, "The store adds the metal value at the day's rate, and GST."), price),
    group('Collections', el('div', { className: 'ticks' },
      collections.map((c) => tick('collection', c.id, c.name, p.collection_ids.includes(c.id))))),
    group('In the store', el('div', { className: 'ticks' },
      tick('active', '1', 'Show in the store', Boolean(p.active)),
      tick('featured', '1', 'Feature on the home page', Boolean(p.featured)),
      tick('bisHallmark', '1', 'BIS hallmarked', Boolean(p.bis_hallmark))))),
  product ? 'Save changes' : 'Add piece', async (data) => {
    const row = {
      ...data, active: input('active').checked, featured: input('featured').checked, bisHallmark: input('bisHallmark').checked,
      collectionIds: [...form.querySelectorAll('[name=collection]:checked')].map((box) => Number(box.value)),
    };
    // Kept for a second try, so a failed photo never adds the piece twice.
    ({ id } = await api(id ? `/api/sf/admin/products/${id}` : '/api/sf/admin/products', row));
    await picker.save(id);
    toast(`${row.name} saved`);
    await storeProducts();
  });

  // Choosing a stock item fills in what the shop already knows about it.
  input('itemId').addEventListener('change', () => {
    const item = items.find((i) => i.id === Number(input('itemId').value));
    if (!item) return;
    const known = {
      purity: item.purity, huid: item.huid, netWeight: item.net_mg / 1000, grossWeight: item.gross_mg / 1000,
      makingType: item.making_type, makingValue: item.making_value / 100, stoneValue: item.stone_paise / 100,
      metal: item.purity.startsWith('S') ? 'silver' : 'gold',
    };
    for (const [name, value] of Object.entries(known)) input(name).value = value;
    if (!input('name').value) input('name').value = item.name;
  });
}

export async function storeProducts() {
  const [{ products }, { collections }, { items }, { pincodes }, stale] = await Promise.all([
    api('/api/sf/admin/products'), api('/api/sf/admin/collections'), api('/api/items?status=in_stock'),
    api('/api/sf/admin/pincodes'), staleRates(),
  ]);
  const used = new Set(products.map((p) => p.item_id).filter(Boolean));
  const edit = (product) => editProduct(product, { collections, items, used });
  const nameOf = (id) => collections.find((c) => c.id === id)?.name;
  const add = button('Add piece', () => edit());

  const state = (p) => {
    if (p.item_status && p.item_status !== 'in_stock') return status(p.item_status);
    return status(p.active ? 'active' : 'hidden');
  };
  const cells = (p) => [
    p.media.length ? photo(p.media[0].url) : el('span', { className: 'muted' }, 'No photo'),
    el('div', {}, el('b', {}, p.name), el('p', { className: 'muted' }, p.collection_ids.map(nameOf).filter(Boolean).join(', ') || 'In no collection')),
    purityLabel(p.purity), `${p.net_weight.toFixed(3)} g`, makingText(p), rupees(p.stone_value),
    p.price === null ? 'No rate set' : rupees(p.price), state(p),
    el('div', { className: 'row' }, action('Edit', () => edit(p)),
      action(p.active ? 'Hide' : 'Show', async () => {
        await api(`/api/sf/admin/products/${p.id}/toggle`, {});
        toast(p.active ? `${p.name} is hidden from the store` : `${p.name} is showing in the store`);
        await storeProducts();
      })),
  ];
  const columns = [['Photo'], ['Piece', 'wrap'], ['Purity'], ['Net', 'num'], ['Making', 'num'], ['Stones', 'num'],
    ['Price with GST', 'num'], ['Status'], ['', 'num']];

  const addAreas = () => formDialog('Add delivery areas', [
    { name: 'pincodes', label: 'Pincodes, separated by spaces or new lines', type: 'textarea', required: true, full: true },
    { name: 'courier', label: 'Courier (optional)', maxLength: 60, full: true },
  ], 'Add areas', async (data) => {
    for (const pincode of data.pincodes.split(/[\s,]+/).filter(Boolean)) {
      await api('/api/sf/admin/pincodes', { pincode, courier: data.courier, serviceable: true });
    }
    await storeProducts();
  });

  show(heading('Store products', el('a', { className: 'button ghost', href: '/store/', target: '_blank' }, 'Open the store'), add),
    stale,
    products.length
      ? panel(null, searchable(columns, products, cells, 'Search name, purity or HUID', 'Nothing here yet.'))
      : emptyState('No pieces in the store yet', 'Add a piece with a photo and it shows in the store straight away.',
        button('Add your first piece', () => edit())),
    panel('Delivery areas', [
      el('p', { className: 'muted' }, 'Customers can order for delivery only to these pincodes. Pick up from the showroom is always open.'),
      table([['Pincode'], ['Courier', 'wrap'], ['Delivery'], ['', 'num']], pincodes.map((a) => [
        sku(a.pincode), a.courier || 'Not set', a.serviceable ? 'On' : 'Off',
        action(a.serviceable ? 'Stop' : 'Start', async () => {
          await api('/api/sf/admin/pincodes', { ...a, serviceable: !a.serviceable, cod: a.cod_available });
          await storeProducts();
        }),
      ]), 'No delivery areas yet, so customers can only choose pick up.'),
    ], action('Add areas', addAreas)));
}

export async function storeOrders() {
  const { orders, online_payment: ready } = await api('/api/sf/admin/orders');
  const send = (o) => formDialog(`Send ${o.number}`, [
    { name: 'courier', label: 'Courier', required: true, maxLength: 200 },
    { name: 'trackingId', label: 'Tracking number', required: true, maxLength: 200 },
  ], 'Mark as sent', async (data) => { await api(`/api/sf/orders/${o.id}/dispatch`, data); await storeOrders(); });
  const done = async (o) => { await api(`/api/sf/orders/${o.id}/deliver`, {}); await storeOrders(); };
  const next = (o) => {
    if (o.status === 'confirmed' && o.fulfillment === 'ship') return action('Mark as sent', () => send(o));
    if (o.status === 'confirmed') return action('Mark as collected', () => done(o));
    if (o.status === 'dispatched') return action('Mark as delivered', () => done(o));
    return '';
  };
  show(heading('Online orders'),
    !ready && el('div', { className: 'notice', role: 'status' },
      el('p', {}, 'Online payment is off. It opens once the Razorpay keys are set on the server.')),
    panel(null, table([['Order'], ['Paid on'], ['Pieces', 'wrap'], ['Customer', 'wrap'], ['Paid', 'num'], ['Status'], ['', 'num']],
      orders.map((o) => [
        el('div', {}, sku(o.number), el('p', { className: 'muted' }, o.invoice_number)), when(o.confirmed_at || o.created_at), o.pieces,
        el('div', {}, el('b', {}, o.ship_name), el('p', { className: 'muted' }, [o.ship_phone || o.customer_phone,
          o.fulfillment === 'pickup' ? 'Pick up from the showroom' : [o.ship_line, o.ship_city, o.ship_state, o.ship_pincode].join(', ')].join(', '))),
        o.coupon_code ? el('div', {}, rupees(o.total), el('p', { className: 'muted' }, `Coupon ${o.coupon_code}`)) : rupees(o.total), status(o.status), next(o),
      ]), 'No paid orders yet. They appear here as soon as a customer pays.')));
}
