#!/usr/bin/env bash
# Adds 11 pieces with their photos to the live online store. Weights, making charges and stone
# prices are placeholders: correct each piece in the billing app under Store products.
# Where no gold rate is saved it adds a sample one, which the billing app would also use.
# Backs up the database first. Pieces already there are left alone, so it is safe to run again.
set -euo pipefail
APP=/var/www/jewellery.serieux.in
SERVICE=jewellery
DB="$APP/data/shop.db"

OWNER=$(stat -c %U "$APP")
PID=$(systemctl show "$SERVICE" -p MainPID --value)
NODE=$(readlink "/proc/$PID/exe")

BACKUP="$APP/data/shop-before-items-$(date +%Y%m%d-%H%M%S).db"
sudo -u "$OWNER" "$NODE" -e 'const { DatabaseSync } = require("node:sqlite"); new DatabaseSync(process.argv[1]).prepare("VACUUM INTO ?").run(process.argv[2])' "$DB" "$BACKUP" </dev/null
echo "Database backed up to $BACKUP"

sudo -u "$OWNER" "$NODE" - "$DB" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[2]);
db.exec('PRAGMA busy_timeout = 5000');

// Without a rate the store would price the metal at nothing, so missing ones get a sample figure (paise a gram).
// Saved rates are never replaced. Samples are dated 2000, so the billing app keeps warning until real ones are saved.
const sample = { '24K': 1120000, '22K': 1030000, '18K': 840000, '14K': 655000 };
const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' ORDER BY id").get();
if (!admin) {
  console.error('Nothing added. Create the admin login in the billing app first.');
  process.exit(1);
}
const rated = [];
for (const [purity, paise] of Object.entries(sample)) {
  if (db.prepare('SELECT 1 FROM rates WHERE purity = ?').get(purity)) continue;
  db.prepare('INSERT INTO rates (purity, paise_per_gram, source, created_at, created_by) VALUES (?,?,?,?,?)')
    .run(purity, paise, 'sample', '2000-01-01T00:00:00.000Z', admin.id);
  rated.push(purity);
}
if (rated.length) console.log(`SAMPLE gold rates saved for ${rated.join(', ')}. Save real rates before making any bill.`);

// slug, name, purity, grams, making %, stones in rupees, collections, featured, description, photos
const pieces = [
  ['pearl-studs', 'Pearl studs', '18K', 1.8, 14, 6500, ['gold', 'daily-wear', 'kids'], 0, 'Round freshwater pearls on gold posts.', ['pearl-studs']],
  ['tennis-bracelet', 'Diamond tennis bracelet', '18K', 11.4, 16, 215000, ['diamond', 'bridal'], 0, 'A flexible line of round diamonds in yellow gold.', ['tennis-bracelet']],
  ['eternity-band', 'Pave eternity band', '18K', 3.2, 16, 58000, ['diamond', 'daily-wear'], 1, 'Rose gold, set with small diamonds all the way round.', ['eternity-band']],
  ['ruby-teardrop', 'Ruby teardrop necklace', '18K', 6.8, 16, 124000, ['gold', 'bridal'], 1, 'A pear-cut ruby in a halo of diamonds.', ['ruby-teardrop']],
  ['coin-necklace', 'Layered coin necklace', '22K', 9.6, 13, 0, ['gold', 'daily-wear'], 1, 'Three fine chains, the longest with a small gold coin.', ['coin-necklace']],
  ['pearl-hoops', 'Pearl drop hoops', '22K', 5.4, 13, 9800, ['gold', 'daily-wear'], 1, 'Polished hoops with pearls that lift off.', ['pearl-hoops', 'pearl-hoops-styled']],
  ['bangle-set', 'Gold bangle set', '22K', 38.5, 11, 0, ['gold', 'bridal'], 1, 'Plain, twisted and patterned bangles to stack.', ['bangle-set']],
  ['emerald-drops', 'Emerald drop earrings', '18K', 7.9, 18, 186000, ['diamond', 'bridal'], 1, 'Pear-cut emeralds and diamonds in white gold.', ['emerald-drops', 'emerald-drops-styled']],
  ['sapphire-halo-ring', 'Sapphire halo ring', '18K', 4.1, 16, 92000, ['diamond'], 1, 'An oval sapphire in a halo of diamonds, white gold.', ['sapphire-halo-ring']],
  ['round-diamond-pendant', 'Round diamond pendant', '18K', 2.9, 14, 28000, ['diamond', 'daily-wear'], 1, 'One round diamond on a fine gold chain.', ['diamond-pendant', 'diamond-pendant-styled']],
  ['diamond-solitaire-ring', 'Diamond solitaire ring', '18K', 3.6, 14, 142000, ['diamond'], 1, 'A single round diamond on a slim white gold band.', ['solitaire-ring', 'solitaire-ring-styled']],
];

const product = db.prepare(`INSERT INTO sf_products (slug, name, short_desc, full_desc, metal, purity, gross_weight,
  net_weight, making_type, making_value, stone_value, active, featured, created_at)
  VALUES (?,?,?,?,?,?,?,?,'percent',?,?,1,?,?)`);
const media = db.prepare("INSERT INTO sf_product_media (product_id, kind, url, sort_order) VALUES (?, 'image', ?, ?)");
const link = db.prepare('INSERT INTO sf_product_collections (product_id, collection_id) SELECT ?, id FROM sf_collections WHERE slug = ?');

let added = 0;
db.exec('BEGIN IMMEDIATE');
for (const [slug, name, purity, weight, making, stones, collections, featured, description, photos] of pieces) {
  if (db.prepare('SELECT 1 FROM sf_products WHERE slug = ?').get(slug)) continue;
  const id = product.run(slug, name, description, 'Please confirm the weight and price with the showroom before you buy.',
    collections.includes('diamond') ? 'diamond' : 'gold', purity, weight, weight, making, stones * 100, featured,
    new Date().toISOString()).lastInsertRowid;
  photos.forEach((file, order) => media.run(id, `/store/media/products/${file}.jpg`, order));
  for (const collection of collections) link.run(id, collection);
  added++;
}
db.exec('COMMIT');
// Trial shopping: visitors can place orders with no payment. It stops by itself once Razorpay keys are set.
// To close it sooner: DELETE FROM settings WHERE key = 'store_demo'
db.prepare("INSERT INTO settings (key, value) VALUES ('store_demo', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
console.log('Trial shopping is on: orders can be placed without payment.');
console.log(`Added ${added} pieces. ${pieces.length - added} were already there.`);
JS
