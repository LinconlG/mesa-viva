import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Database } from './database.js';

export function parseCookies(header?: string) {
  return Object.fromEntries((header ?? '').split(';').map(value => value.trim().split('=').map(decodeURIComponent)).filter(parts => parts.length === 2) as Array<[string, string]>);
}

export function ensureAdminSecret(db: Database) {
  const current = db.prepare("SELECT value FROM system_state WHERE key='admin_session_secret'").get() as { value: string } | undefined;
  if (current) return current.value;
  const value = randomBytes(32).toString('hex');
  db.prepare("INSERT INTO system_state(key,value,updated_at) VALUES ('admin_session_secret',?,datetime('now'))").run(value);
  return value;
}

export function adminToken(secret: string) {
  const expires = Date.now() + 1000 * 60 * 60 * 12;
  const signature = createHmac('sha256', secret).update(String(expires)).digest('base64url');
  return `${expires}.${signature}`;
}

export function validAdminToken(secret: string, token?: string) {
  if (!token) return false;
  const [expires, signature] = token.split('.');
  if (!expires || !signature || Number(expires) <= Date.now()) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(expires).digest('base64url'));
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
