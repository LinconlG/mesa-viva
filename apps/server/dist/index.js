import Fastify, {} from 'fastify';
import fastifyStatic from '@fastify/static';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './database.js';
import { approveJoin, archiveCampaign, assignCharacter, claimApprovedJoin, createCampaign, createCharacter, deleteCampaign, exportCampaign, getCharacterSheet, listCampaigns, listCharacters, listJoinRequests, listParticipants, previewInvite, recoverSession, rejectJoin, requestJoin, restoreCampaign, revokeParticipant, rotateInvite, setAdminPassword, setRoomOpen, updateCampaign, updateCharacterSheet, verifyAdminPassword } from './campaigns.js';
import { attachRealtime } from './realtime.js';
import { registerDiceRoutes } from './dice.js';
import { registerChatRoutes } from './chat.js';
import { registerSoundRoutes } from './sounds.js';
import { registerVoiceRoutes } from './voice.js';
import { validateServerDeployment } from './deployment.js';
import { registerCombatRoutes } from './combat.js';
import { movePlayerToken } from './movement.js';
import { adminToken, ensureAdminSecret, parseCookies, validAdminToken } from './session.js';
import { activateScene, createAsset, createScene, createSceneToken, deleteAsset, deleteScene, deleteSceneToken, getActiveScene, getAssetImage, getPlayerActiveScene, getScene, getSceneImage, listAssets, listScenes, moveSceneToken, moveSceneTokenAsMaster, setSceneImage, setSceneImageAsset, updateScene, updateSceneToken } from './scenes.js';
import { createNpcTemplate, deleteNpcTemplate, getNpcTemplate, instantiateNpcs, listNpcTemplates, updateNpcTemplate } from './npcs.js';
import { setCharacterPortrait } from './portraits.js';
import { deleteObstacle, saveObstacle } from './obstacles.js';
import { applyPlayerVision, chooseObserver, resetExploration, setTokenVision, setVision } from './vision.js';
import { changeFogRegion } from './manualFog.js';
import { deleteLight, saveLight, setAmbient } from './lighting.js';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../../../');
function sendError(reply, error) {
    const code = error instanceof Error ? error.message : 'unknown_error';
    const statuses = {
        campaign_limit: 409, campaign_not_found: 404, campaign_delete_confirmation_mismatch: 409, invite_not_found: 404, room_closed: 409,
        request_not_found: 404, request_unavailable: 409, participant_not_found: 404, participant_limit: 409,
        character_not_found: 404, character_access_denied: 403, invalid_campaign_name: 400, invalid_display_name: 400,
        npc_template_not_found: 404, invalid_npc_count: 400,
        invalid_character_kind: 400, invalid_companion_parent: 400,
        invalid_obstacle: 400, obstacle_not_found: 404, obstacle_limit: 409, movement_blocked: 409,
        invalid_movement_command: 400, movement_conflict: 409, movement_paused: 409, movement_out_of_turn: 409, movement_budget_exceeded: 409,
        invalid_vision_range: 400, observer_not_allowed: 403,
        invalid_fog_region: 400, fog_region_not_found: 404, fog_region_limit: 409,
        invalid_lighting: 400, light_not_found: 404, light_limit: 409,
        invalid_character_name: 400, invalid_scene_name: 400, invalid_grid_kind: 400,
        invalid_scene_scale: 400, invalid_scene_image: 400, scene_image_too_large: 413,
        invalid_asset_image: 400, invalid_asset_category: 400, invalid_asset_dimensions: 400, invalid_asset_name: 400, asset_too_large: 413,
        invalid_token_name: 400, invalid_token_size: 400, invalid_token_position: 400,
        scene_not_found: 404, scene_image_not_found: 404, scene_layer_locked: 409, active_scene_delete_denied: 409, asset_not_found: 404,
        token_not_found: 404, token_control_denied: 403, token_locked: 409, character_token_exists: 409, movement_unavailable: 409, weak_password: 400
    };
    return reply.code(statuses[code] ?? 500).send({ error: code });
}
export async function buildApp(options = {}) {
    const databasePath = options.databasePath ?? process.env.DATABASE_PATH ?? join(root, 'data/mesa-viva.sqlite');
    const db = openDatabase(databasePath);
    const secret = ensureAdminSecret(db);
    const app = Fastify({ logger: process.env.NODE_ENV !== 'test', trustProxy: process.env.TRUST_PROXY_LOOPBACK === 'true' ? '127.0.0.1' : false });
    const secureCookie = process.env.COOKIE_SECURE === 'true' ? '; Secure' : '';
    app.addContentTypeParser(/^image\/(png|jpeg|webp|gif)$/, { parseAs: 'buffer', bodyLimit: 25 * 1024 * 1024 }, (_request, body, done) => done(null, body));
    const hub = attachRealtime({ server: app.server, db, adminSecret: secret });
    registerDiceRoutes(app, db, secret, hub);
    const chat = registerChatRoutes(app, db, secret, hub);
    const sounds = registerSoundRoutes(app, db, secret, hub);
    const voice = registerVoiceRoutes(app, db, secret, hub);
    registerCombatRoutes(app, db, secret, hub);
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
            reply.header('set-cookie', `mesa_admin=${adminToken(secret)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secureCookie}`);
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
        reply.header('set-cookie', `mesa_admin=${adminToken(secret)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secureCookie}`);
        return { ok: true };
    });
    app.post('/api/admin/logout', async (_request, reply) => {
        reply.header('set-cookie', `mesa_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie}`);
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
            if (!campaign.roomOpen) {
                chat.clear(campaign.id);
                sounds.stop(campaign.id);
                voice.invalidate(campaign.id);
            }
            else
                hub.chatCleared(campaign.id);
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
            voice.invalidate(campaign.id);
            chat.clear(campaign.id);
            sounds.stop(campaign.id);
            hub.disconnectCampaign(campaign.id);
            hub.campaignsChanged();
            return { campaign };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/campaigns/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const campaignId = request.params.id;
            const body = request.body;
            const clearSounds = sounds.prepareRemoval(campaignId);
            const result = deleteCampaign(db, campaignId, body?.confirmationName);
            voice.invalidate(campaignId);
            chat.clear(campaignId);
            clearSounds();
            hub.disconnectCampaign(campaignId);
            hub.sceneChanged(campaignId);
            hub.campaignsChanged();
            return result;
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
            const character = createCharacter(db, campaignId, { name: body?.name ?? '', ...(body?.participantId !== undefined ? { participantId: body.participantId } : {}), ...(body?.kind ? { kind: body.kind } : {}), ...(body?.parentCharacterId ? { parentCharacterId: body.parentCharacterId } : {}) });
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
    app.get('/api/characters/:id/sheet', async (request, reply) => {
        try {
            const characterId = request.params.id;
            const result = getCharacterSheet(db, characterId);
            const admin = validAdminToken(secret, parseCookies(request.headers.cookie).mesa_admin);
            const session = admin ? null : recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
            if (!admin && (!session || result.character.participantId !== session.participantId))
                return reply.code(403).send({ error: 'character_access_denied' });
            return result;
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    function authorizedCharacter(request) {
        const { character } = getCharacterSheet(db, request.params.id);
        const cookies = parseCookies(request.headers.cookie);
        if (!validAdminToken(secret, cookies.mesa_admin)) {
            const session = recoverSession(db, cookies.mesa_session ?? '');
            if (!session || session.participantId !== character.participantId)
                throw new Error('character_access_denied');
        }
        return character;
    }
    app.get('/api/characters/:id/portrait', async (request, reply) => {
        try {
            const character = authorizedCharacter(request);
            if (!character.portraitAssetId)
                throw new Error('asset_not_found');
            const image = getAssetImage(db, character.portraitAssetId);
            return reply.header('cache-control', 'private, no-store').type(image.mime).send(image.data);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/characters/:id/portrait', async (request, reply) => {
        try {
            const current = authorizedCharacter(request);
            const character = setCharacterPortrait(db, current.id, { mime: String(request.headers['content-type'] ?? ''), fileName: decodeURIComponent(String(request.headers['x-file-name'] ?? 'retrato')), width: Number(request.headers['x-image-width']), height: Number(request.headers['x-image-height']) }, request.body);
            hub.accessChanged(character.campaignId);
            return { character };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/characters/:id/portrait', async (request, reply) => {
        try {
            const current = authorizedCharacter(request);
            if (!db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(current.campaignId))
                throw new Error('campaign_not_found');
            db.prepare('UPDATE characters SET portrait_asset_id=NULL,updated_at=? WHERE id=?').run(new Date().toISOString(), current.id);
            hub.accessChanged(current.campaignId);
            return { character: getCharacterSheet(db, current.id).character };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/characters/:id/sheet', async (request, reply) => {
        try {
            const characterId = request.params.id;
            const current = getCharacterSheet(db, characterId);
            const admin = validAdminToken(secret, parseCookies(request.headers.cookie).mesa_admin);
            const session = admin ? null : recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
            if (!admin && (!session || current.character.participantId !== session.participantId))
                return reply.code(403).send({ error: 'character_access_denied' });
            const body = request.body;
            if (body?.baseHitPoints && JSON.stringify(body.baseHitPoints) !== JSON.stringify(current.sheet.hitPoints))
                return reply.code(409).send({ error: 'sheet_hp_conflict' });
            if (body?.baseSlots && JSON.stringify(body.baseSlots) !== JSON.stringify(current.sheet.spellcasting.slots))
                return reply.code(409).send({ error: 'sheet_slots_conflict' });
            const result = updateCharacterSheet(db, characterId, body?.sheet);
            hub.accessChanged(result.character.campaignId);
            hub.characterChanged(characterId, true);
            return result;
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/campaigns/:id/scenes', { preHandler: requireAdmin }, async (request) => ({ scenes: listScenes(db, request.params.id) }));
    app.get('/api/scenes/:id/token-preview', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const scene = getScene(db, request.params.id);
            const tokenId = request.query.tokenId;
            if (typeof tokenId !== 'string' || !scene.tokens.some(token => token.id === tokenId))
                throw new Error('observer_not_allowed');
            scene.tokens = scene.tokens.filter(token => (scene.layers.tokens.visible && !token.hidden) || token.id === tokenId);
            return reply.header('cache-control', 'private, no-store').send({ scene: applyPlayerVision(db, scene, '', { tokenPerspectiveId: tokenId, persistExploration: false }) });
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/scenes/:id/player-preview', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const scene = getScene(db, request.params.id);
            const query = request.query;
            const participantId = query.participantId ?? '';
            if (!db.prepare('SELECT id FROM participants WHERE id=? AND campaign_id=? AND access_revoked_at IS NULL').get(participantId, scene.campaignId))
                throw new Error('participant_not_found');
            scene.tokens = scene.layers.tokens.visible ? scene.tokens.filter(token => !token.hidden) : [];
            const preview = applyPlayerVision(db, scene, participantId, { persistExploration: false });
            return reply.header('cache-control', 'private, no-store').send({ scene: preview });
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.put('/api/scenes/:id/vision', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const sceneId = request.params.id;
            const body = request.body;
            const campaignId = setVision(db, sceneId, Boolean(body?.enabled), typeof body?.memoryEnabled === 'boolean' ? body.memoryEnabled : undefined, typeof body?.manualEnabled === 'boolean' ? body.manualEnabled : undefined);
            const scene = getScene(db, sceneId);
            if (scene.status === 'active')
                hub.sceneChanged(campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.put('/api/tokens/:id/vision', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const result = setTokenVision(db, request.params.id, Boolean(body?.grantsVision), Number(body?.rangeMeters), body?.darkvisionMeters === undefined ? undefined : Number(body.darkvisionMeters));
            const scene = getScene(db, result.sceneId);
            if (scene.status === 'active')
                hub.sceneChanged(result.campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/fog-regions', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const sceneId = request.params.id;
            const campaignId = changeFogRegion(db, sceneId, request.body);
            const scene = getScene(db, sceneId);
            if (scene.status === 'active')
                hub.sceneChanged(campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.put('/api/scenes/:id/lighting', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const sceneId = request.params.id;
            const campaignId = setAmbient(db, sceneId, request.body?.ambient ?? '');
            const scene = getScene(db, sceneId);
            hub.sceneTokensChanged(scene.id);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/lights', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const sceneId = request.params.id;
            const campaignId = saveLight(db, sceneId, request.body);
            const scene = getScene(db, sceneId);
            hub.sceneTokensChanged(scene.id);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/scenes/:id/lights/:lightId', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const params = request.params;
            const campaignId = saveLight(db, params.id, request.body, params.lightId);
            const scene = getScene(db, params.id);
            hub.sceneTokensChanged(scene.id);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/scenes/:id/lights/:lightId', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const params = request.params;
            const campaignId = deleteLight(db, params.id, params.lightId);
            const scene = getScene(db, params.id);
            hub.sceneTokensChanged(scene.id);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/scenes/:id/fog-regions/:regionId', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const params = request.params;
            const campaignId = changeFogRegion(db, params.id, null, params.regionId);
            const scene = getScene(db, params.id);
            if (scene.status === 'active')
                hub.sceneChanged(campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/exploration/reset', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const sceneId = request.params.id;
            const body = request.body;
            if (body?.tokenId !== undefined && (typeof body.tokenId !== 'string' || !body.tokenId))
                throw new Error('token_not_found');
            const campaignId = resetExploration(db, sceneId, body?.tokenId);
            const scene = getScene(db, sceneId);
            if (scene.status === 'active')
                hub.sceneChanged(campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.put('/api/session/observer', async (request, reply) => {
        const session = recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
        if (!session)
            return reply.code(401).send({ error: 'session_required' });
        try {
            const scene = getActiveScene(db, session.campaignId);
            if (!scene)
                throw new Error('scene_not_found');
            chooseObserver(db, scene.id, session.participantId, request.body?.tokenId ?? '');
            hub.sceneTokensChanged(scene.id);
            return { scene: getPlayerActiveScene(db, session.campaignId, session.participantId) };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/obstacles', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const sceneId = request.params.id;
            const body = request.body;
            if (!body)
                throw new Error('invalid_obstacle');
            const obstacles = saveObstacle(db, sceneId, body);
            const scene = getScene(db, sceneId);
            if (scene.status === 'active')
                hub.sceneChanged(scene.campaignId);
            return { obstacles };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/scenes/:id/obstacles/:obstacleId', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const params = request.params;
            const body = request.body;
            if (!body)
                throw new Error('invalid_obstacle');
            const obstacles = saveObstacle(db, params.id, body, params.obstacleId);
            const scene = getScene(db, params.id);
            if (scene.status === 'active')
                hub.sceneChanged(scene.campaignId);
            return { obstacles };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/scenes/:id/obstacles/:obstacleId', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const params = request.params;
            const obstacles = deleteObstacle(db, params.id, params.obstacleId);
            const scene = getScene(db, params.id);
            if (scene.status === 'active')
                hub.sceneChanged(scene.campaignId);
            return { obstacles };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/campaigns/:id/npc-templates', { preHandler: requireAdmin }, async (request) => ({ templates: listNpcTemplates(db, request.params.id) }));
    app.post('/api/campaigns/:id/npc-templates', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            return createNpcTemplate(db, request.params.id, request.body?.name ?? '');
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/npc-templates/:id/sheet', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            return getNpcTemplate(db, request.params.id);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/npc-templates/:id/sheet', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            return updateNpcTemplate(db, request.params.id, { sheet: request.body?.sheet });
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/npc-templates/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            return updateNpcTemplate(db, request.params.id, { name: request.body?.name ?? '' });
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/npc-templates/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            deleteNpcTemplate(db, request.params.id);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/npcs', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const result = instantiateNpcs(db, request.params.id, { templateId: body?.templateId ?? '', count: Number(body?.count ?? 1), hidden: body?.hidden !== false });
            hub.accessChanged(result.campaignId);
            hub.sceneTokensChanged(request.params.id);
            return { tokens: result.tokens, characters: listCharacters(db, result.campaignId) };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/campaigns/:id/library', { preHandler: requireAdmin }, async (request) => {
        const query = request.query;
        return { assets: listAssets(db, request.params.id, query) };
    });
    app.post('/api/campaigns/:id/library', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const headers = request.headers;
            const asset = createAsset(db, request.params.id, {
                name: decodeURIComponent(String(headers['x-asset-name'] ?? '')),
                fileName: decodeURIComponent(String(headers['x-file-name'] ?? 'imagem')),
                mime: String(headers['content-type'] ?? ''), category: String(headers['x-asset-category'] ?? 'illustration'),
                width: Number(headers['x-image-width']), height: Number(headers['x-image-height'])
            }, request.body);
            return { asset };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/library/:id/image', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const image = getAssetImage(db, request.params.id);
            return reply.type(image.mime).send(image.data);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/campaigns/:campaignId/library/:assetId', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const params = request.params;
            deleteAsset(db, params.campaignId, params.assetId);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/scenes/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            return { scene: getScene(db, request.params.id) };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/campaigns/:id/scenes', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            return { scene: createScene(db, request.params.id, { name: body?.name ?? '', gridKind: body?.gridKind ?? 'square', ...(body?.assetId ? { assetId: body.assetId } : {}) }) };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/scenes/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const scene = updateScene(db, request.params.id, { name: body?.name ?? '', gridKind: body?.gridKind ?? 'square', gridSize: Number(body?.gridSize), gridOffsetX: Number(body?.gridOffsetX), gridOffsetY: Number(body?.gridOffsetY), gridOpacity: Number(body?.gridOpacity), gridThickness: Number(body?.gridThickness), metersPerCell: Number(body?.metersPerCell), snapEnabled: Boolean(body?.snapEnabled), imageWidth: Number(body?.imageWidth), imageHeight: Number(body?.imageHeight), ...(body?.gridColor ? { gridColor: body.gridColor } : {}), ...(body?.layers ? { layers: body.layers } : {}) });
            if (scene.status === 'active')
                hub.sceneChanged(scene.campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/activate', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const wasActive = getScene(db, request.params.id).status === 'active';
            const scene = activateScene(db, request.params.id);
            if (!wasActive)
                sounds.sceneActivated(scene.id);
            hub.sceneChanged(scene.campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/scenes/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const result = deleteScene(db, request.params.id);
            return { ok: true, campaignId: result.campaignId };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/image-asset', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const scene = setSceneImageAsset(db, request.params.id, request.body.assetId ?? '');
            if (scene.status === 'active')
                hub.sceneChanged(scene.campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.put('/api/scenes/:id/image', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const name = decodeURIComponent(String(request.headers['x-file-name'] ?? 'mapa'));
            const scene = setSceneImage(db, request.params.id, request.body, String(request.headers['content-type'] ?? ''), name, Number(request.headers['x-image-width']), Number(request.headers['x-image-height']));
            if (scene.status === 'active')
                hub.sceneChanged(scene.campaignId);
            return { scene };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/scenes/:id/image', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const image = getSceneImage(db, request.params.id);
            return reply.header('cache-control', 'private, no-cache').type(image.mime).send(image.data);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/scenes/:id/tokens', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const token = createSceneToken(db, request.params.id, body);
            hub.sceneTokensChanged(token.sceneId);
            return { token };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/tokens/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            const token = updateSceneToken(db, request.params.id, { name: body.name ?? '', controllerId: body.controllerId ?? null, assetId: body.assetId ?? null, footprint: Number(body.footprint), visualSize: Number(body.visualSize), rotation: Number(body.rotation), hidden: Boolean(body.hidden), locked: Boolean(body.locked) });
            hub.sceneTokensChanged(token.sceneId);
            return { token };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.patch('/api/tokens/:id/position', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const body = request.body;
            if (body?.countMovement === true)
                return movePlayerToken(db, hub, request.params.id, 'admin', body, true);
            const token = moveSceneTokenAsMaster(db, request.params.id, Number(body.x), Number(body.y));
            hub.sceneTokensChanged(token.sceneId);
            return { token };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.delete('/api/tokens/:id', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const tokenId = request.params.id;
            const token = db.prepare('SELECT scene_id sceneId FROM scene_tokens WHERE id=?').get(tokenId);
            deleteSceneToken(db, tokenId);
            if (token)
                hub.sceneTokensChanged(token.sceneId);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.put('/api/tokens/:id/move', async (request, reply) => {
        const session = recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
        if (!session)
            return reply.code(401).send({ error: 'session_required' });
        try {
            return movePlayerToken(db, hub, request.params.id, session.participantId, request.body);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/session/tokens/:id/image', async (request, reply) => {
        const session = recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
        if (!session)
            return reply.code(401).send({ error: 'session_required' });
        const scene = getPlayerActiveScene(db, session.campaignId, session.participantId);
        const token = scene?.tokens.find(item => item.id === request.params.id);
        if (!token || !token.assetId)
            return reply.code(404).send({ error: 'asset_not_found' });
        try {
            const image = getAssetImage(db, token.assetId);
            return reply.header('cache-control', 'private, no-cache').type(image.mime).send(image.data);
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
                reply.header('set-cookie', `mesa_session=${result.sessionToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000${secureCookie}`);
            return { status: result.status, expiresAt: result.status === 'approved' ? result.expiresAt : undefined };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/participants/:id/revoke', { preHandler: requireAdmin }, async (request, reply) => {
        try {
            const result = revokeParticipant(db, request.params.id);
            voice.invalidate(result.campaignId);
            hub.disconnectParticipant(request.params.id);
            hub.accessChanged(result.campaignId);
            return { ok: true };
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.get('/api/session', async (request) => ({ session: recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '') }));
    app.get('/api/session/scene', async (request, reply) => {
        const session = recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
        if (!session)
            return reply.code(401).send({ error: 'session_required' });
        return { scene: getPlayerActiveScene(db, session.campaignId, session.participantId) };
    });
    app.get('/api/session/scene/image', async (request, reply) => {
        const session = recoverSession(db, parseCookies(request.headers.cookie).mesa_session ?? '');
        if (!session)
            return reply.code(401).send({ error: 'session_required' });
        const scene = getActiveScene(db, session.campaignId);
        if (!scene)
            return reply.code(404).send({ error: 'scene_not_found' });
        if (!scene.layers.background.visible)
            return reply.code(404).send({ error: 'scene_image_not_found' });
        try {
            const image = getSceneImage(db, scene.id);
            return reply.header('cache-control', 'private, no-cache').type(image.mime).send(image.data);
        }
        catch (error) {
            return sendError(reply, error);
        }
    });
    app.post('/api/session/logout', async (_request, reply) => {
        reply.header('set-cookie', `mesa_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie}`);
        return { ok: true };
    });
    if (options.serveStatic !== false)
        app.setNotFoundHandler((request, reply) => request.url.startsWith('/api/') ? reply.code(404).send({ error: 'not_found' }) : reply.sendFile('index.html'));
    app.addHook('onClose', () => { hub.close(); db.close(); });
    return app;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        process.loadEnvFile(join(root, '.env'));
    }
    catch (error) {
        if (error.code !== 'ENOENT')
            throw error;
    }
    validateServerDeployment();
    const port = Number(process.env.PORT || 3000);
    const host = process.env.HOST || '0.0.0.0';
    const app = await buildApp();
    await app.listen({ port, host });
}
