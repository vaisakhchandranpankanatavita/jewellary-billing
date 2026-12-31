import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, extname } from 'node:path';
import { createSessions } from './auth.js';
import { fetchSpotInr } from './goldPrice.js';
import { createContext } from './lib/context.js';
import { HttpError, bad } from './lib/input.js';
import admin from './modules/admin.js';
import catalog from './modules/catalog.js';
import sales from './modules/sales.js';
import services from './modules/services.js';
import office from './modules/office.js';
import reports from './modules/reports.js';
import { SCHEMA as SF_SCHEMA } from './storefront/db.js';
import storefront from './storefront/routes.js';
import { createPayments } from './storefront/razorpay.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };

// Everything comes from this server. The store page alone may also open Razorpay's payment window,
// whose script adds its own inline styles.
const CSP = "default-src 'self'";
const STORE_CSP = `${CSP}; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; `
  + "frame-src https://api.razorpay.com https://checkout.razorpay.com; img-src 'self' data: https://*.razorpay.com; "
  + "connect-src 'self' https://*.razorpay.com";
const STORE_PAGES = ['/store', '/store/', '/store/index.html'];
const PHOTO_LIMIT = 3_000_000;

// Only files found in public/ at start-up can ever be served.
function staticFiles() {
  const files = new Map();
  for (const entry of readdirSync(PUBLIC, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !TYPES[extname(entry.name)]) continue;
    const path = join(entry.parentPath, entry.name);
    files.set(`/${relative(PUBLIC, path).replaceAll('\\', '/')}`, path);
  }
  files.set('/', join(PUBLIC, 'index.html'));
  files.set('/store', join(PUBLIC, 'store/index.html'));
  files.set('/store/', join(PUBLIC, 'store/index.html'));
  return files;
}

async function readBody(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Send JSON');
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new HttpError(413, 'Request too large');
  }
  try {
    const parsed = JSON.parse(raw || '{}');
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    // handled below
  }
  throw bad('Invalid JSON');
}

// Product photos arrive as the file itself. Being an image type, a form on another site cannot send one.
async function readPhoto(req) {
  if (!/^image\/(jpeg|png)$/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send a JPG or PNG photo');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > PHOTO_LIMIT) throw new HttpError(413, 'That photo is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

// demoLogins is set only by src/demo/server.js; the shop server never publishes any login.
export function createApp(db, {
  getSpot = fetchSpotInr, now = () => new Date(), demoLogins = null, secureCookies = false,
  payments = createPayments(),
} = {}) {
  db.exec(SF_SCHEMA);
  const ctx = createContext(db, now);
  ctx.getSpot = getSpot;
  ctx.demoLogins = demoLogins;
  ctx.payments = payments;
  const sessions = createSessions();
  const routes = [];
  // access: 'public' | 'user' (any login) | 'admin'
  const route = (method, path, access, handler, read = readBody) =>
    routes.push({ method, pattern: new RegExp(`^${path.replaceAll(':id', '(\\d+)')}$`), access, handler, read });
  admin(ctx, route, sessions, secureCookies);
  for (const register of [catalog, sales, services, office, reports]) register(ctx, route);
  storefront(db, ctx, route, readPhoto);
  const files = staticFiles();

  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP);
    try {
      const url = new URL(req.url, 'http://localhost');
      if (STORE_PAGES.includes(url.pathname)) res.setHeader('Content-Security-Policy', STORE_CSP);
      const file = req.method === 'GET' ? files.get(url.pathname) : null;
      if (file) {
        const content = await readFile(file);
        const headers = { 'Content-Type': TYPES[extname(file)], 'Accept-Ranges': 'bytes' };
        // iPhones and iPads only play a video that can be sent in parts.
        const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
        if (from === undefined || Number(from) >= content.length || (to && Number(to) < Number(from))) {
          res.writeHead(200, headers);
          return res.end(content);
        }
        const part = content.subarray(Number(from), to ? Number(to) + 1 : undefined);
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${from}-${Number(from) + part.length - 1}/${content.length}` });
        return res.end(part);
      }
      let match;
      const found = routes.find((r) => r.method === req.method && (match = url.pathname.match(r.pattern)));
      if (!found) throw new HttpError(404, 'Not found');

      const token = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];
      const userId = token ? sessions.userId(token) : null;
      const user = userId ? ctx.one('SELECT * FROM users WHERE id = ? AND active = 1', userId) : null;
      if (found.access !== 'public' && !user) throw new HttpError(401, 'Please sign in');
      if (found.access === 'admin' && user.role !== 'admin') throw new HttpError(403, 'Admin login required');

      const body = req.method === 'POST' ? await found.read(req) : {};
      const result = await found.handler({ body, user, token, req, res, query: url.searchParams, params: match.slice(1) });
      // Permanent record of who changed what. Request bodies are not stored.
      if (req.method === 'POST' && user && url.pathname !== '/api/quote') {
        ctx.insert('activity', { at: ctx.stamp(), user: user.username, action: url.pathname.replace('/api/', '') });
      }
      if (!res.writableEnded) sendJson(res, 200, result);
    } catch (error) {
      if (!error.status) console.error(error);
      if (!res.headersSent) sendJson(res, error.status ?? 500, { error: error.status ? error.message : 'Something went wrong' });
      else res.end();
    }
  });
}
