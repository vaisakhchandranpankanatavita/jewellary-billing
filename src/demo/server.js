// Demo mode: a separate database with sample data and published logins. This computer only.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from '../db.js';
import { createApp } from '../app.js';
import { DEMO_LOGINS, seedDemo, seedStorefront } from './seed.js';

// Fixed on purpose: the demo never opens your shop database and never listens on the network.
const dbFile = fileURLToPath(new URL('../../data/demo.db', import.meta.url));
// Hosts such as Render set PORT; locally DEMO_PORT or 3001 is used.
const port = Number(process.env.PORT ?? process.env.DEMO_PORT ?? 3001);
// Local by default. A hosting service sets HOST to 0.0.0.0 so the port is reachable.
const host = process.env.HOST ?? '127.0.0.1';
const removeDatabase = () => ['', '-wal', '-shm'].forEach((suffix) => rmSync(dbFile + suffix, { force: true }));

if (process.argv.includes('--reset')) removeDatabase();

const db = openDb(dbFile);
const clock = { daysAgo: 0 };
const server = createApp(db, {
  demoLogins: DEMO_LOGINS,
  now: () => new Date(Date.now() - clock.daysAgo * 86400000),
});
const empty = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;

server.listen(port, host, async () => {
  if (empty) {
    try {
      await seedDemo(`http://127.0.0.1:${port}`, clock);
    } catch (error) {
      console.error(error.message);
      console.error('Run "npm run demo:reset" to start the demo again.');
      process.exit(1);
    }
  }
  // Also fills demo databases created before the store existed.
  await seedStorefront(`http://127.0.0.1:${port}`).catch((error) => console.error(error.message));
  console.log(`Demo running at http://${host}:${port}`);
});
