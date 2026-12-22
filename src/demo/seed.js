// Sample data for demo mode only. It is created through the same API the screens use,
// so every demo record obeys the same checks and books balanced accounts.

// These passwords are public by design. They exist only in the separate demo database.
export const DEMO_LOGINS = [
  { role: 'admin', label: 'Admin', username: 'demo-admin', password: 'Demo-Admin-2026' },
  { role: 'staff', label: 'Counter staff', username: 'demo-staff', password: 'Demo-Staff-2026' },
];

// clock.daysAgo moves the app's date back, so the sales chart has history.
export async function seedDemo(base, clock) {
  let cookie = '';
  async function call(path, body) {
    const response = await fetch(base + path, body === undefined ? { headers: { cookie } } : {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const data = await response.json();
    if (!response.ok) throw new Error(`Demo data failed at ${path}: ${data.error}`);
    return data;
  }
  const day = (ahead) => new Date(Date.now() + 330 * 60000 + ahead * 86400000).toISOString().slice(0, 10);

  const [admin, staff] = DEMO_LOGINS;
  clock.daysAgo = 20;
  await call('/api/setup', { username: admin.username, password: admin.password });
  await call('/api/users', { username: staff.username, password: staff.password, role: 'staff' });
  await call('/api/settings', {
    shop_name: 'Demo Jewellers', shop_address: '12 Sample Road, Demo Town', shop_phone: '0000000000', shop_gstin: '',
    invoice_terms: 'Sample bill for demonstration only.', repair_gst_percent: 18, low_stock_level: 2,
  });
  await call('/api/branches', { name: 'City branch' });
  // Sample figures, not market rates. Use "Fetch latest prices" for live ones.
  await call('/api/rates', { source: 'demo sample',
    rates: { '24K': 11200, '22K': 10300, '18K': 8400, '14K': 6550, S999: 135, S925: 125 } });
  await call('/api/vouchers', { kind: 'capital', amount: 1500000, mode: 'Bank transfer', memo: 'Opening bank capital' });
  await call('/api/vouchers', { kind: 'capital', amount: 100000, mode: 'Cash', memo: 'Opening cash' });

  const { id: supplierId } = await call('/api/suppliers', { name: 'Sample Bullion Traders', phone: '0000000001' });
  const { id: purchaseId } = await call('/api/purchases', { supplierId, billNo: 'SBT-101', billDate: day(-20),
    taxable: 400000, gst: 12000, paid: 250000, mode: 'Bank transfer' });

  const ids = {};
  const stock = [
    ['RG001', 'Ladies ring', 'Ring', '22K', 4.4, 4.1], ['RG002', 'Band ring', 'Ring', '22K', 6, 6],
    ['RG003', 'Stone ring', 'Ring', '18K', 3.8, 3.1], ['CH014', 'Rope chain', 'Chain', '22K', 16.2, 16.2],
    ['CH015', 'Box chain', 'Chain', '22K', 12.4, 12.4], ['BG007', 'Temple bangle', 'Bangle', '22K', 22.5, 21.8],
    ['BG008', 'Plain bangle', 'Bangle', '22K', 14, 14], ['ER003', 'Stud earrings', 'Earrings', '18K', 3.9, 3.2],
    ['ER004', 'Jhumka pair', 'Earrings', '22K', 9.6, 8.9], ['AN002', 'Silver anklet', 'Anklet', 'S925', 38, 38],
    ['CN001', 'Silver coin', 'Coin', 'S999', 20, 20], ['PD005', 'Leaf pendant', 'Pendant', '22K', 3.2, 3],
  ];
  for (const [index, [tag, name, category, purity, grossWeight, netWeight]] of stock.entries()) {
    const silver = purity.startsWith('S');
    const fromSupplier = index < 3;
    ids[tag] = (await call('/api/items', {
      tag, name, category, purity, grossWeight, netWeight, wastage: silver ? 0 : 6, makingType: 'per_gram',
      makingValue: silver ? 25 : 550, stoneCharge: purity === '18K' ? 4500 : 0,
      stoneDetails: purity === '18K' ? 'Sample stones' : '', cost: Math.round(netWeight * (silver ? 100 : 8500)),
      source: fromSupplier ? 'purchase' : 'opening', purchaseId: fromSupplier ? purchaseId : undefined,
      branchId: tag === 'BG008' ? 2 : 1,
    })).id;
  }

  const asha = { name: 'Asha Sample', phone: '9000000001', address: 'Demo Town' };
  const ravi = { name: 'Ravi Sample', phone: '9000000002', address: 'Demo Town' };
  const meera = { name: 'Meera Sample', phone: '9000000003', address: 'Demo Town' };
  await call('/api/customers', { ...meera, birthday: `1990${day(3).slice(4)}` });

  async function sell(daysAgo, tags, customer, { mode = 'UPI', part, oldGold = [] } = {}) {
    clock.daysAgo = daysAgo;
    const itemIds = tags.map((t) => ids[t]);
    const quote = await call('/api/quote', { itemIds, oldGold });
    const amount = part ?? (quote.total - quote.oldGoldTotal) / 100;
    await call('/api/invoices', { itemIds, oldGold, customer, expectedTotal: quote.total, payments: [{ mode, amount }] });
  }
  await sell(11, ['RG001'], asha);
  await sell(8, ['PD005'], ravi, { mode: 'Card' });
  await sell(5, ['ER003'], meera, { part: 20000 });
  await sell(2, ['CH015'], ravi, { mode: 'Bank transfer',
    oldGold: [{ description: 'Old chain', grossWeight: 4, netWeight: 3.8, purity: 91.6 }] });
  await sell(0, ['CN001'], asha, { mode: 'Cash' });

  clock.daysAgo = 0;
  const { id: karigarId } = await call('/api/karigars', { name: 'Suresh (sample)', phone: '0000000002' });
  await call(`/api/karigars/${karigarId}/entries`, { type: 'issue', weight: 40, purity: 91.6, note: 'Necklace job' });
  await call('/api/orders', { ...ravi, description: 'Bridal necklace, antique finish', purity: '22K', weight: 40,
    estimate: 450000, dueDate: day(16), karigarId, advance: 25000, mode: 'UPI' });
  await call('/api/repairs', { ...asha, article: 'Chain', weight: 8, work: 'Solder broken clasp', charge: 600, dueDate: day(4) });
  await call('/api/schemes', { ...meera, monthly: 5000, months: 11, bonus: 2500, mode: 'UPI' });
  await call('/api/loans', { ...asha, pledge: 'Two sample bangles', purity: '22K', grossWeight: 24, netWeight: 23,
    principal: 100000, interest: 1.25, dueDate: day(180), mode: 'Bank transfer' });

  const { users } = await call('/api/users');
  const { id: employeeId } = await call('/api/employees', { name: 'Counter staff (sample)', job: 'Sales',
    salary: 22000, commission: 0.5, userId: users.find((u) => u.username === staff.username).id });
  await call(`/api/employees/${employeeId}/attendance`, { day: day(0), status: 'present' });
  await call('/api/vouchers', { kind: 'expense', account: '5500', amount: 18000, mode: 'Bank transfer', memo: 'Showroom rent' });
  await call('/api/logout', {});
}

// Sample pieces for the online store. Does nothing once the store has products.
export async function seedStorefront(base) {
  let cookie = '';
  async function call(path, body) {
    const response = await fetch(base + path, body === undefined ? { headers: { cookie } } : {
      method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const data = await response.json();
    if (!response.ok) throw new Error(`Demo store data failed at ${path}: ${data.error}`);
    return data;
  }
  const [admin] = DEMO_LOGINS;
  await call('/api/login', { username: admin.username, password: admin.password });

  // Sample pieces named after the photographs in public/store/media/products. Weights and prices are made up.
  const existing = (await call('/api/sf/admin/products')).products;
  if (!existing.some((p) => p.slug === 'sapphire-halo-ring')) {
    // Demo databases made before the photographs keep their old pieces, hidden.
    for (const old of existing.filter((p) => p.active)) await call(`/api/sf/admin/products/${old.id}/toggle`, {});
    const { collections } = await call('/api/sf/admin/collections');
    const idOf = (slug) => collections.find((c) => c.slug === slug).id;
    // slug, name, purity, grams, making %, stones in rupees, carat, collections, featured, description, second photo
    const pieces = [
      ['pearl-studs', 'Pearl studs', '18K', 1.8, 14, 6500, 0, ['gold', 'daily-wear', 'kids'], false, 'Round freshwater pearls on gold posts.'],
      ['tennis-bracelet', 'Diamond tennis bracelet', '18K', 11.4, 16, 215000, 3, ['diamond', 'bridal'], false, 'A flexible line of round diamonds in yellow gold.'],
      ['eternity-band', 'Pave eternity band', '18K', 3.2, 16, 58000, 0.9, ['diamond', 'daily-wear'], true, 'Rose gold, set with small diamonds all the way round.'],
      ['ruby-teardrop', 'Ruby teardrop necklace', '18K', 6.8, 16, 124000, 0.6, ['gold', 'bridal'], true, 'A pear-cut ruby in a halo of diamonds.'],
      ['coin-necklace', 'Layered coin necklace', '22K', 9.6, 13, 0, 0, ['gold', 'daily-wear'], true, 'Three fine chains, the longest with a small gold coin.'],
      ['pearl-hoops', 'Pearl drop hoops', '22K', 5.4, 13, 9800, 0, ['gold', 'daily-wear'], true, 'Polished hoops with pearls that lift off.', true],
      ['bangle-set', 'Gold bangle set', '22K', 38.5, 11, 0, 0, ['gold', 'bridal'], true, 'Plain, twisted and patterned bangles to stack.'],
      ['emerald-drops', 'Emerald drop earrings', '18K', 7.9, 18, 186000, 1.8, ['diamond', 'bridal'], true, 'Pear-cut emeralds and diamonds in white gold.', true],
      ['sapphire-halo-ring', 'Sapphire halo ring', '18K', 4.1, 16, 92000, 0.7, ['diamond'], true, 'An oval sapphire in a halo of diamonds, white gold.'],
      ['round-diamond-pendant', 'Round diamond pendant', '18K', 2.9, 14, 28000, 0.3, ['diamond', 'daily-wear'], true, 'One round diamond on a fine gold chain.', true, 'diamond-pendant'],
      ['diamond-solitaire-ring', 'Diamond solitaire ring', '18K', 3.6, 14, 142000, 1, ['diamond'], true, 'A single round diamond on a slim white gold band.', true, 'solitaire-ring'],
    ];
    for (const [slug, name, purity, weight, making, stones, carat, slugs, featured, shortDesc, styled, photo = slug] of pieces) {
      const { id } = await call('/api/sf/admin/products', {
        slug, name, purity, metal: slugs.includes('diamond') ? 'diamond' : 'gold', netWeight: weight, grossWeight: weight,
        makingType: 'percent', makingValue: making, stoneValue: stones, diamondCarat: carat,
        shortDesc, fullDesc: 'Sample piece for demonstration only.', bisHallmark: true, active: true, featured,
        collectionIds: slugs.map(idOf),
      });
      for (const [sortOrder, file] of [photo, styled && `${photo}-styled`].filter(Boolean).entries()) {
        await call(`/api/sf/admin/products/${id}/media`, { url: `/store/media/products/${file}.jpg`, sortOrder });
      }
    }
  }
  // Sample delivery areas so checkout can be tried.
  for (const pincode of ['680001', '682001', '695001']) {
    await call('/api/sf/admin/pincodes', { pincode, serviceable: true, courier: 'Sample courier' });
  }
  await call('/api/logout', {});
}
