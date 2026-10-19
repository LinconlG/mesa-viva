import Fastify, {} from 'fastify';
import fastifyStatic from '@fastify/static';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './database.js';
import { approveJoin, archiveCampaign, assignCharacter, claimApprovedJoin, createCampaign, createCharacter, exportCampaign, listCampaigns, listCharacters, listJoinRequests, listParticipants, previewInvite, recoverSession, rejectJoin, requestJoin, restoreCampaign, revokeParticipant, rotateInvite, setAdminPassword, setRoomOpen, updateCampaign, verifyAdminPassword } from './campaigns.js';
import { attachRealtime } from './realtime.js';
import { adminToken, ensureAdminSecret, parseCookies, validAdminToken } from './session.js';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../../');
function sendError(reply, error) {
    const code = error instanceof Error ? error.message : 'unknown_error';
    const statuses = {
        campaign_limit: 409, campaign_not_found: 404, invite_not_found: 404, room_closed: 409,
        request_not_found: 404, request_unavailable: 409, participant_not_found: 404, participant_limit: 409,
        character_not_found: 404, invalid_campaign_name: 400, invalid_display_name: 400,
        invalid_character_name: 400, weak_password: 400
    };
    return reply.code(statuses[code] ?? 500).send({ error: code });
}
export async function buildApp(options = {}) {
    const databasePath = options.databasePath ?? process.env.DATABASE_PATH ?? join(root, 'data/mesa-viva.sqlite');
    const db = openDatabase(databasePath);
    const secret = ensureAdminSecret(db);
    const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });
    const hub = attachRealtime({ server: app.server, db, adminSecret: secret });
    const loginAttempts = new Map();
    function allowLogin(ip) {
        const now = Date.now();
        const current = loginAttempts.get(ip);
        if (!current || current.resetAt <= now) {
            loginAttempts.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
            return true;
        }
        if (current.count >= 10)
            return false;
        current.count++;
        return true;
    }
    if (options.serveStatic !== false)
        await app.register(fastifyStatic, { root: join(root, 'dist'), wildcard: false });
    const requireAdmin = async (request, reply) => {
        if (!validAdminToken(secret, parseCookies(request.headers.cookie).mesa_admin))
            return reply.code(401).send({ error: 'admin_required' });
    };
    app.get('/api/health', async () => ({ status: 'ok', stage: 1, database: 'ready', revision: Number(db.prepare("SELECT value FROM system_state WHERE key='state_revision'").get().value) }));
    app.get('/api/foundation', async () => ({ grid: ['square', 'hex-pointy', 'hex-flat', 'none'], collision: 'swept-circle', audio: 'interaction-gated', voice: 'pending-external-proof', realtime: 'socket.io' }));
    app.get('/api/admin/status', async (request) => ({ configured: Boolean(db.prepare('SELECT id FROM admin_credentials WHERE id=1').get()), authenticated: validAdminToken(secret, parseCookies(request.headers.cookie).mesa_admin) }));
    app.post('/api/admin/setup', async (request, reply) => {
        if (db.prepare('SELECT id FROM admin_credentials WHERE id=1').get())
            return reply.code(409).send({ error: 'already_configured' });
        try {
            setAdminPassword(db, request.body?.password ?? '');
            reply.header('set-cookie', `mesa_admin=${adminToken(secret)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/admin/login', async (request, reply) => {
        if (!allowLogin(request.ip))
            return reply.code(429).send({ error: 'too_many_attempts' });
        if (!verifyAdminPassword(db, request.body?.password ?? ''))
            return reply.code(401).send({ error: 'invalid_password' });
        loginAttempts.delete(request.ip);
        reply.header('set-cookie', `mesa_admin=${adminToken(secret)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
        return { ok: true };
    });
    app.post('/api/admin/logout', async (_request, reply) => {
        reply.header('set-cookie', 'mesa_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
        return { ok: true };
    });
    app.get('/api/campaigns', { preHandler: requireAdmin }, async () => ({ campaigns: listCampaigns(db) }));
    app.post('/api/campaigns', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaign = createCampaign(db, request.body);
            hub.campaignsChanged();
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/campaigns/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const campaign = updateCampaign(db, request.params.id, { name: body?.name ?? '', summary: body?.summary ?? '' });
            hub.campaignsChanged();
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/campaigns/:id/room', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaign = setRoomOpen(db, request.params.id, Boolean(request.body.open));
            hub.accessChanged(campaign.id);
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/campaigns/:id/archive', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaign = archiveCampaign(db, request.params.id);
            hub.disconnectCampaign(campaign.id);
            hub.campaignsChanged();
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/campaigns/:id/restore', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaign = restoreCampaign(db, request.params.id);
            hub.campaignsChanged();
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/campaigns/:id/export', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaignId = request.params.id;
            const exported = exportCampaign(db, campaignId);
            const filename = String(exported.campaign.name ?? 'campanha').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'campanha';
            reply.header('content-disposition', `attachment; filename="${filename}.mesa-viva.json"`);
            reply.header('content-type', 'application/json; charset=utf-8');
            return exported;
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/campaigns/:id/invite/rotate', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaign = rotateInvite(db, request.params.id);
            hub.campaignsChanged();
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/campaigns/:id/access', { preHandler: requireAdmin }, async (request) => {
        const campaignId = request.params.id;
        return {
            requests: listJoinRequests(db, campaignId),
            participants: listParticipants(db, campaignId),
            characters: listCharacters(db, campaignId),
            onlineParticipantIds: hub.onlineParticipantIds(campaignId)
        };
    });
    app.post('/api/campaigns/:id/characters', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaignId = request.params.id;
            const body = request.body;
            const character = createCharacter(db, campaignId, { name: body?.name ?? '', participantId: body?.participantId ?? null });
            hub.accessChanged(campaignId);
            return { character };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/characters/:id/assign', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const character = assignCharacter(db, request.params.id, body?.participantId ?? null);
            hub.accessChanged(character.campaignId);
            return { character };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/join/:inviteCode', async (request, reply) => {
        try {
            return previewInvite(db, request.params.inviteCode);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/join/:inviteCode', async (request, reply) => {
        try {
            const join = requestJoin(db, request.params.inviteCode, request.body.displayName ?? '');
            hub.accessChanged(join.campaignId);
            return join;
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/join-requests/:id/approve', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const result = approveJoin(db, request.params.id, request.body ?? {});
            hub.accessChanged(result.campaignId);
            return result;
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/join-requests/:id/reject', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const result = rejectJoin(db, request.params.id);
            hub.accessChanged(result.campaignId);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/join-requests/:id/claim', async (request, reply) => {
        try {
            const result = claimApprovedJoin(db, request.params.id, request.body.claimCode ?? '');
            if (result.status === 'approved')
                reply.header('set-cookie', `mesa_session=${result.sessionToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000`);
            return { status: result.status, expiresAt: result.status === 'approved' ? result.expiresAt : undefined };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/participants/:id/revoke', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const result = revokeParticipant(db, request.params.id);
            hub.disconnectParticipant(request.params.id);
            hub.accessChanged(result.campaignId);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/session', async (request) => ({ session: recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '') }));
    app.post('/api/session/logout', async (_request, reply) => {
        reply.header('set-cookie', 'mesa_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
        return { ok: true };
    });
    if (options.serveStatic !== false)
        app.setNotFoundHandler((request, reply) => request.url.startsWith('/api/') ? reply.code(404).send({ error: 'not_found' }) : reply.sendFile('index.html'));
    app.addHook('onClose', () => { hub.close(); db.close(); });
    return app;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const port = Number(process.env.PORT || 3000);
    const host = process.env.HOST || '0.0.0.0';
    const app = await buildApp();
    await app.listen({ port, host });
}
