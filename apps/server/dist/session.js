import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
export function parseCookies(header) {
    return Object.fromEntries((header ?? '').split(';').map(value => value.trim().split('=').map(decodeURIComponent)).filter(parts => parts.length === 2));
}
export function ensureAdminSecret(db) {
    const current = db.prepare("SELECT value FROM system_state WHERE key='admin_session_secret'").get();
    if (current)
        return current.value;
    const value = randomBytes(32).toString('hex');
    db.prepare("INSERT INTO system_state(key,value,updated_at) VALUES ('admin_session_secret',?,datetime('now'))").run(value);
    return value;
}
export function adminToken(secret) {
    const expires = Date.now() + 1000 * 60 * 60 * 12;
    const signature = createHmac('sha256', secret).update(String(expires)).digest('base64url');
    return `${expires}.${signature}`;
}
export function validAdminToken(secret, token) {
    if (!token)
        return false;
    const [expires, signature] = token.split('.');
    if (!expires || !signature || Number(expires) <= Date.now())
        return false;
    const expected = Buffer.from(createHmac('sha256', secret).update(expires).digest('base64url'));
    const received = Buffer.from(signature);
    return expected.length === received.length && timingSafeEqual(expected, received);
}
