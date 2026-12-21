import { mkdirSync, readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword, verifyPassword } from '../auth.js';
import { HttpError, bad, text, optional, oneOf, scaled } from '../lib/input.js';
import { SHOP_KEYS } from '../lib/context.js';

function password(value) {
  const result = String(value ?? '');
  if (result.length < 8) throw bad('Password must be at least 8 characters');
  if (result.length > 200) throw bad('Password is too long');
  return result;
}

export default function admin(ctx, route, sessions, secureCookies = false) {
  const { all, one, run, insert, must, unique, tx, shopSettings } = ctx;
  const publicUser = (u) => ({ id: u.id, username: u.username, role: u.role });
  const cookie = (value, extra = '') => `sid=${value}; HttpOnly; SameSite=Strict; Path=/${secureCookies ? '; Secure' : ''}${extra}`;
  const signIn = (res, user) => {
    res.setHeader('Set-Cookie', cookie(sessions.start(user.id)));
    return publicUser(user);
  };

  route('GET', '/api/session', 'public', ({ user }) => ({
    needsSetup: one('SELECT COUNT(*) AS n FROM users').n === 0,
    user: user ? publicUser(user) : null,
    ...(ctx.demoLogins ? { demoLogins: ctx.demoLogins } : {}),
  }));
  route('POST', '/api/setup', 'public', ({ body, res }) => {
    const username = text(body.username, 'Username', { max: 40 });
    const password_hash = hashPassword(password(body.password));
    const id = tx(() => {
      if (one('SELECT COUNT(*) AS n FROM users').n > 0) throw new HttpError(403, 'Setup is already complete');
      return insert('users', { username, password_hash, role: 'admin' });
    });
    return signIn(res, { id, username, role: 'admin' });
  });
  route('POST', '/api/login', 'public', ({ body, res }) => {
    const name = text(body.username, 'Username', { max: 40 });
    if (sessions.locked(name)) throw new HttpError(429, 'Too many failed attempts. Try again in 5 minutes.');
    const user = one('SELECT * FROM users WHERE username = ? AND active = 1', name);
    if (!user || !verifyPassword(String(body.password ?? ''), user.password_hash)) {
      sessions.failed(name);
      throw new HttpError(401, 'Wrong username or password');
    }
    sessions.succeeded(name);
    return signIn(res, user);
  });
  route('POST', '/api/logout', 'user', ({ token, res }) => {
    sessions.end(token);
    res.setHeader('Set-Cookie', cookie('', '; Max-Age=0'));
    return { ok: true };
  });

  route('GET', '/api/settings', 'user', () => shopSettings());
  route('POST', '/api/settings', 'admin', ({ body }) => {
    const values = Object.fromEntries(SHOP_KEYS.map((k) => [k, optional(body[k], k.replaceAll('_', ' '), 500)]));
    values.repair_gst_percent = String(scaled(body.repair_gst_percent, 1, 'Repair GST %', { max: 28 }));
    values.low_stock_level = String(scaled(body.low_stock_level, 1, 'Low stock level', { max: 1000 }));
    for (const [key, value] of Object.entries(values)) {
      run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
    }
    return shopSettings();
  });

  route('GET', '/api/users', 'admin', () => ({ users: all('SELECT id, username, role, active FROM users ORDER BY id') }));
  route('POST', '/api/users', 'admin', ({ body }) => {
    const row = {
      username: text(body.username, 'Username', { max: 40 }),
      role: oneOf(body.role, ['admin', 'staff'], 'Role'),
      password_hash: hashPassword(password(body.password)),
    };
    unique(() => insert('users', row), 'That username is already used');
    return { ok: true };
  });
  route('POST', '/api/users/:id/active', 'admin', ({ body, params, user }) => {
    const target = must('users', params[0], 'Login');
    if (target.id === user.id) throw bad('You cannot disable your own login');
    run('UPDATE users SET active = ? WHERE id = ?', body.active ? 1 : 0, target.id);
    if (!body.active) sessions.endForUser(target.id);
    return { ok: true };
  });
  route('POST', '/api/password', 'user', ({ body, user }) => {
    if (!verifyPassword(String(body.current ?? ''), user.password_hash)) throw bad('Current password is wrong');
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password(body.password)), user.id);
    return { ok: true };
  });

  route('GET', '/api/activity', 'admin', () => ({ rows: all('SELECT * FROM activity ORDER BY id DESC LIMIT 300') }));

  // A complete, consistent copy of the database, including every record.
  route('GET', '/api/backup', 'admin', ({ res }) => {
    mkdirSync(tmpdir(), { recursive: true });
    const folder = mkdtempSync(join(tmpdir(), 'shop-backup-'));
    try {
      const file = join(folder, 'backup.db');
      ctx.db.prepare('VACUUM INTO ?').run(file);
      const content = readFileSync(file);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="jewellery-backup-${ctx.today()}.db"`,
      });
      res.end(content);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
}
