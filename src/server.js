import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';

const dbFile = process.env.DB_FILE ?? fileURLToPath(new URL('../data/shop.db', import.meta.url));
const port = Number(process.env.PORT ?? 3000);
// Local only by default. For other counters on the shop network, put it behind HTTPS first.
const host = process.env.HOST ?? '127.0.0.1';

createApp(openDb(dbFile), { secureCookies: process.env.SECURE_COOKIES === 'true' }).listen(port, host, () => {
  console.log(`Jewellery billing running at http://${host}:${port}`);
});
