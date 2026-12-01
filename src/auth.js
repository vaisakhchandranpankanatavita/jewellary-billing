import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SESSION_MS = 10 * 60 * 60 * 1000; // one shop day
const MAX_FAILURES = 5;
const LOCK_MS = 5 * 60 * 1000;

export function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

export function createSessions() {
  const sessions = new Map();
  const failures = new Map();
  return {
    start(userId) {
      const token = randomBytes(32).toString('hex');
      sessions.set(token, { userId, expires: Date.now() + SESSION_MS });
      return token;
    },
    userId(token) {
      const session = sessions.get(token);
      if (!session) return null;
      if (session.expires < Date.now()) {
        sessions.delete(token);
        return null;
      }
      return session.userId;
    },
    end(token) {
      sessions.delete(token);
    },
    endForUser(userId) {
      for (const [token, session] of sessions) if (session.userId === userId) sessions.delete(token);
    },
    locked(username) {
      const entry = failures.get(username.toLowerCase());
      return Boolean(entry && entry.count >= MAX_FAILURES && Date.now() - entry.last < LOCK_MS);
    },
    failed(username) {
      const key = username.toLowerCase();
      const entry = failures.get(key);
      const fresh = !entry || Date.now() - entry.last >= LOCK_MS;
      failures.set(key, { count: fresh ? 1 : entry.count + 1, last: Date.now() });
    },
    succeeded(username) {
      failures.delete(username.toLowerCase());
    },
  };
}
