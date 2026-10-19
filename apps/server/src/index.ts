import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { Server } from 'socket.io';
import { createHmac, randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, type Database } from './database.js';
import {
  approveJoin,
  archiveCampaign,
  claimApprovedJoin,
  createCampaign,
  listCampaigns,
  listJoinRequests,
  listParticipants,
  recoverSession,
  requestJoin,
  revokeParticipant,
  rotateInvite,
  setAdminPassword,
  setRoomOpen,
  verifyAdminPassword
} from './campaigns.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../../');

function cookies(request: FastifyRequest) {
  return Object.fromEntries((request.headers.cookie ?? '').split(';').map(value => value.trim().split('=').map(decodeURIComponent)).filter(parts => parts.length === 2) as Array<[string, string]>);
}

function ensureAdminSecret(db: Database) {
  const current = db.prepare("SELECT value FROM system_state WHERE key='admin_session_secret'").get() as { value: string } | undefined;
  if (current) return current.value;
  const value = randomBytes(32).toString('hex');
  db.prepare("INSERT INTO system_state(key,value,updated_at) VALUES ('admin_session_secret',?,datetime('now'))").run(value);
  return value;
}

function adminToken(secret: string) {
  const expires = Date.now() + 1000 * 60 * 60 * 12;
  const signature = createHmac('sha256', secret).update(String(expires)).digest('base64url');
  return `${expires}.${signature}`;
}

function validAdminToken(secret: string, token?: string) {
  if (!token) return false;
  const [expires, signature] = token.split('.');
  if (!expires || !signature || Number(expires) <= Date.now()) return false;
  return createHmac('sha256', secret).update(expires).digest('base64url') === signature;
}

function sendError(reply: FastifyReply, error: unknown) {
  const code = error instanceof Error ? error.message : 'unknown_error';
  const statuses: Record<string, number> = {
    campaign_limit: 409, campaign_not_found: 404, invite_not_found: 404, room_closed: 409,
    request_not_found: 404, request_unavailable: 409, participant_not_found: 404,
    invalid_campaign_name: 400, invalid_display_name: 400, weak_password: 400
  };
  return reply.code(statuses[code] ?? 500).send({ error: code });
}

export async function buildApp(options: { databasePath?: string; serveStatic?: boolean } = {}) {
  const databasePath = options.databasePath ?? process.env.DATABASE_PATH ?? join(root, 'data/mesa-viva.sqlite');
  const db = openDatabase(databasePath);
  const secret = ensureAdminSecret(db);
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  if (options.serveStatic !== false) await app.register(fastifyStatic, { root: join(root, 'dist'), wildcard: false });

  const requireAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
    if (!validAdminToken(secret, cookies(request).mesa_admin)) return reply.code(401).send({ error: 'admin_required' });
  };

  app.get('/api/health', async () => ({ status: 'ok', stage: 1, database: 'ready', revision: Number((db.prepare("SELECT value FROM system_state WHERE key='state_revision'").get() as { value: string }).value) }));
  app.get('/api/foundation', async () => ({ grid: ['square', 'hex-pointy', 'hex-flat', 'none'], collision: 'swept-circle', audio: 'interaction-gated', voice: 'pending-external-proof' }));

  app.get('/api/admin/status', async request => ({ configured: Boolean(db.prepare('SELECT id FROM admin_credentials WHERE id=1').get()), authenticated: validAdminToken(secret, cookies(request).mesa_admin) }));
  app.post('/api/admin/setup', async (request, reply) => {
    if (db.prepare('SELECT id FROM admin_credentials WHERE id=1').get()) return reply.code(409).send({ error: 'already_configured' });
    try {
      setAdminPassword(db, (request.body as { password?: string } | null)?.password ?? '');
      reply.header('set-cookie', `mesa_admin=${adminToken(secret)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
      return { ok: true };
    } catch (error) { return sendError(reply, error); }
  });
  app.post('/api/admin/login', async (request, reply) => {
    if (!verifyAdminPassword(db, (request.body as { password?: string } | null)?.password ?? '')) return reply.code(401).send({ error: 'invalid_password' });
    reply.header('set-cookie', `mesa_admin=${adminToken(secret)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
    return { ok: true };
  });
  app.post('/api/admin/logout', async (_request, reply) => {
    reply.header('set-cookie', 'mesa_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    return { ok: true };
  });

  app.get('/api/campaigns', { preHandler: requireAdmin }, async () => ({ campaigns: listCampaigns(db) }));
  app.post('/api/campaigns', { preHandler: requireAdmin }, async (request, reply) => {
    try { return { campaign: createCampaign(db, request.body as { name: string; summary?: string }) }; }
    catch (error) { return sendError(reply, error); }
  });
  app.post('/api/campaigns/:id/room', { preHandler: requireAdmin }, async (request, reply) => {
    try { return { campaign: setRoomOpen(db, (request.params as { id: string }).id, Boolean((request.body as { open?: boolean }).open)) }; }
    catch (error) { return sendError(reply, error); }
  });
  app.post('/api/campaigns/:id/archive', { preHandler: requireAdmin }, async (request, reply) => {
    try { return { campaign: archiveCampaign(db, (request.params as { id: string }).id) }; }
    catch (error) { return sendError(reply, error); }
  });
  app.post('/api/campaigns/:id/invite/rotate', { preHandler: requireAdmin }, async (request, reply) => {
    try { return { campaign: rotateInvite(db, (request.params as { id: string }).id) }; }
    catch (error) { return sendError(reply, error); }
  });
  app.get('/api/campaigns/:id/access', { preHandler: requireAdmin }, async request => {
    const id = (request.params as { id: string }).id;
    return { requests: listJoinRequests(db, id), participants: listParticipants(db, id) };
  });
  app.post('/api/join/:inviteCode', async (request, reply) => {
    try { return requestJoin(db, (request.params as { inviteCode: string }).inviteCode, (request.body as { displayName?: string }).displayName ?? ''); }
    catch (error) { return sendError(reply, error); }
  });
  app.post('/api/join-requests/:id/approve', { preHandler: requireAdmin }, async (request, reply) => {
    try { return approveJoin(db, (request.params as { id: string }).id, (request.body as { participantId?: string } | null)?.participantId); }
    catch (error) { return sendError(reply, error); }
  });
  app.post('/api/join-requests/:id/claim', async (request, reply) => {
    try {
      const result = claimApprovedJoin(db, (request.params as { id: string }).id, (request.body as { claimCode?: string }).claimCode ?? '');
      if (result.status === 'approved') reply.header('set-cookie', `mesa_session=${result.sessionToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000`);
      return { status: result.status, expiresAt: result.status === 'approved' ? result.expiresAt : undefined };
    } catch (error) { return sendError(reply, error); }
  });
  app.post('/api/participants/:id/revoke', { preHandler: requireAdmin }, async (request, reply) => {
    try { revokeParticipant(db, (request.params as { id: string }).id); return { ok: true }; }
    catch (error) { return sendError(reply, error); }
  });
  app.get('/api/session', async request => ({ session: recoverSession(db, cookies(request).mesa_session ?? '') }));

  if (options.serveStatic !== false) app.setNotFoundHandler((request, reply) => request.url.startsWith('/api/') ? reply.code(404).send({ error: 'not_found' }) : reply.sendFile('index.html'));

  const io = new Server(app.server, { serveClient: false });
  io.on('connection', socket => {
    socket.emit('foundationStatus', { revision: 0, stage: 1 });
    socket.on('ping', (sentAt, acknowledge) => { if (typeof sentAt === 'number' && typeof acknowledge === 'function') acknowledge(Date.now()); });
  });
  app.addHook('onClose', () => { io.close(); db.close(); });
  return app;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const app = await buildApp();
  await app.listen({ port, host });
}
