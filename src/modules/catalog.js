// Metal rates, branches, stock items and physical stock checks.
import * as billing from '../billing.js';
import { HttpError, bad, conflict, text, optional, oneOf, money, weight, scaled } from '../lib/input.js';

export default function catalog(ctx, route) {
  const { all, one, run, insert, must, unique, tx, stamp, post, currentRates } = ctx;
  const purityNames = Object.keys(billing.PURITIES);
  // Staff never receive purchase cost.
  const itemView = (item, user) => {
    if (user.role === 'admin') return item;
    const { cost_paise, ...rest } = item;
    return rest;
  };

  route('GET', '/api/rates', 'user', () => ({ rates: currentRates() }));
  route('GET', '/api/rates/live', 'user', async ({ query }) => {
    const premium = Number(query.get('premium') || 0);
    const silverPremium = Number(query.get('silverPremium') || 0);
    if (![premium, silverPremium].every((p) => Number.isFinite(p) && p >= -20 && p <= 50)) {
      throw bad('Premium must be between -20 and 50');
    }
    let spot;
    try {
      spot = await ctx.getSpot();
    } catch (error) {
      console.error('Metal price fetch failed:', error.message);
      throw new HttpError(502, 'Could not fetch live prices. Check the internet connection or enter rates by hand.');
    }
    return {
      ...spot, premium, silverPremium,
      rates: {
        ...billing.ratesFromSpot('gold', spot.gold, premium),
        ...billing.ratesFromSpot('silver', spot.silver, silverPremium),
      },
    };
  });
  route('POST', '/api/rates', 'admin', ({ body, user }) => {
    const source = text(body.source || 'manual', 'Source', { max: 80 });
    const entries = purityNames
      .filter((p) => body.rates?.[p] !== undefined && body.rates[p] !== '')
      .map((p) => [p, scaled(body.rates[p], 100, `${p} rate`, { min: 1 })]);
    if (!entries.length) throw bad('Enter at least one rate');
    tx(() => {
      for (const [purity, paise_per_gram] of entries) {
        insert('rates', { purity, paise_per_gram, source, created_at: stamp(), created_by: user.id });
      }
    });
    return { rates: currentRates() };
  });
  route('GET', '/api/rates/history', 'user', () => ({
    rows: all('SELECT purity, paise_per_gram, source, created_at FROM rates ORDER BY id DESC LIMIT 60'),
  }));

  route('GET', '/api/branches', 'user', () => ({ branches: all('SELECT * FROM branches ORDER BY id') }));
  route('POST', '/api/branches', 'admin', ({ body }) => {
    const name = text(body.name, 'Branch name', { max: 60 });
    unique(() => insert('branches', { name }), 'That branch already exists');
    return { ok: true };
  });

  route('GET', '/api/items', 'user', ({ user, query }) => {
    const status = oneOf(query.get('status') || 'in_stock', ['in_stock', 'sold', 'removed'], 'Status');
    const items = all(`SELECT i.*, b.name AS branch FROM items i JOIN branches b ON b.id = i.branch_id
                       WHERE i.status = ? ORDER BY i.id DESC`, status);
    const rates = ctx.rateMap();
    const priced = (i) => ({
      ...i,
      price: i.status === 'in_stock' && rates[i.purity] ? billing.priceLine(i, rates[i.purity]).amount : null,
    });
    return { items: items.map((i) => itemView(priced(i), user)) };
  });

  route('POST', '/api/items', 'admin', ({ body, user }) => {
    const gross_mg = weight(body.grossWeight, 'Gross weight');
    const net_mg = weight(body.netWeight, 'Net weight');
    if (net_mg > gross_mg) throw bad('Net weight cannot be more than gross weight');
    const source = oneOf(body.source || 'opening', ['opening', 'purchase', 'workshop'], 'Stock source');
    const huid = optional(body.huid, 'HUID', 6).toUpperCase();
    if (huid && !/^[A-Z0-9]{6}$/.test(huid)) throw bad('HUID must be 6 letters or digits');
    const row = {
      tag: text(body.tag, 'Tag number', { max: 30 }),
      name: text(body.name, 'Item name'),
      category: text(body.category, 'Category', { max: 60 }),
      purity: oneOf(body.purity, purityNames, 'Purity'),
      huid, gross_mg, net_mg,
      wastage_bp: scaled(body.wastage || 0, 100, 'Wastage %', { max: 5000 }),
      making_type: oneOf(body.makingType, billing.MAKING_TYPES, 'Making charge type'),
      making_value: money(body.makingValue, 'Making charge'),
      stone_paise: money(body.stoneCharge, 'Stone charge'),
      stone_details: optional(body.stoneDetails, 'Stone details'),
      cost_paise: money(body.cost, 'Cost'),
      source, purchase_id: null,
      branch_id: must('branches', body.branchId || 1, 'Branch').id,
      created_at: stamp(),
    };
    if (!/^[\x20-\x7e]+$/.test(row.tag)) throw bad('Tag number must use English letters, digits and symbols');
    return tx(() => {
      if (source === 'purchase') {
        const purchase = must('purchases', body.purchaseId, 'Purchase bill');
        const used = one('SELECT COALESCE(SUM(cost_paise), 0) AS n FROM items WHERE purchase_id = ?', purchase.id).n;
        if (used + row.cost_paise > purchase.taxable) throw bad('Item costs would exceed the purchase bill value');
        row.purchase_id = purchase.id;
      }
      const id = unique(() => insert('items', row), 'That tag number is already used');
      // Purchases are already booked on the supplier bill.
      if (source !== 'purchase') {
        post(user, {
          memo: `Stock added ${row.tag}`, refType: 'item', refId: id,
          lines: [['1200', row.cost_paise, 0], [source === 'opening' ? '3000' : '1210', 0, row.cost_paise]],
        });
      }
      return { id };
    });
  });

  route('POST', '/api/items/:id/remove', 'admin', ({ body, params, user }) => {
    const reason = text(body.reason, 'Reason');
    return tx(() => {
      const item = must('items', params[0], 'Item');
      if (item.status !== 'in_stock') throw conflict('Only in-stock items can be removed');
      run(`UPDATE items SET status = 'removed', removed_reason = ? WHERE id = ?`, reason, item.id);
      post(user, {
        memo: `Stock written off ${item.tag}: ${reason}`, refType: 'item', refId: item.id,
        lines: [['5100', item.cost_paise, 0], ['1200', 0, item.cost_paise]],
      });
      return { ok: true };
    });
  });

  route('POST', '/api/items/:id/transfer', 'admin', ({ body, params }) => {
    const branch = must('branches', body.branchId, 'Branch');
    const result = run(`UPDATE items SET branch_id = ? WHERE id = ? AND status = 'in_stock'`, branch.id, Number(params[0]));
    if (!result.changes) throw conflict('Only in-stock items can be moved');
    return { ok: true };
  });

  // Physical stock check: scan every tag in a branch, then see what is missing.
  function checkDetail(id) {
    const check = must('stock_checks', id, 'Stock check');
    const branch = must('branches', check.branch_id, 'Branch').name;
    const scanned = all(`SELECT i.id, i.tag, i.name FROM stock_scans s JOIN items i ON i.id = s.item_id
                         WHERE s.check_id = ? ORDER BY i.tag`, check.id);
    const pending = check.closed_at
      ? JSON.parse(check.missing_tags)
      : all(`SELECT id, tag, name FROM items WHERE status = 'in_stock' AND branch_id = ?
             AND id NOT IN (SELECT item_id FROM stock_scans WHERE check_id = ?) ORDER BY tag`, check.branch_id, check.id);
    return { ...check, branch, scanned, pending };
  }
  route('GET', '/api/stock-checks', 'user', () => ({
    rows: all(`SELECT c.*, b.name AS branch FROM stock_checks c JOIN branches b ON b.id = c.branch_id
               ORDER BY c.id DESC LIMIT 50`),
  }));
  route('GET', '/api/stock-checks/:id', 'user', ({ params }) => checkDetail(params[0]));
  route('POST', '/api/stock-checks', 'admin', ({ body }) => {
    const branch = must('branches', body.branchId, 'Branch');
    if (one('SELECT id FROM stock_checks WHERE branch_id = ? AND closed_at IS NULL', branch.id)) {
      throw conflict('This branch already has an open stock check');
    }
    return checkDetail(insert('stock_checks', { branch_id: branch.id, started_at: stamp() }));
  });
  route('POST', '/api/stock-checks/:id/scan', 'user', ({ body, params }) => {
    const check = must('stock_checks', params[0], 'Stock check');
    if (check.closed_at) throw conflict('This stock check is closed');
    const item = one('SELECT * FROM items WHERE tag = ?', text(body.tag, 'Tag number', { max: 30 }));
    if (!item) throw new HttpError(404, 'No item has this tag');
    if (item.status !== 'in_stock') throw conflict(`${item.tag} is marked ${item.status}`);
    if (item.branch_id !== check.branch_id) throw conflict(`${item.tag} belongs to another branch`);
    run('INSERT OR IGNORE INTO stock_scans (check_id, item_id) VALUES (?, ?)', check.id, item.id);
    return checkDetail(check.id);
  });
  route('POST', '/api/stock-checks/:id/close', 'admin', ({ params }) => {
    const detail = checkDetail(params[0]);
    if (detail.closed_at) throw conflict('This stock check is closed');
    run('UPDATE stock_checks SET closed_at = ?, expected = ?, found = ?, missing_tags = ? WHERE id = ?',
      stamp(), detail.scanned.length + detail.pending.length, detail.scanned.length,
      JSON.stringify(detail.pending), detail.id);
    return checkDetail(detail.id);
  });
}
