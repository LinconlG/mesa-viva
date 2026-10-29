import { randomUUID } from 'node:crypto';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { recoverSession } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';
import { getActiveScene, listSceneTokens } from './scenes.js';
import { authorizedObserver, chooseObserver } from './vision.js';
import { attenuation, measureMapPath, snapMapPoint } from '@mesa-viva/domain';
// Only the backend sees coordinates. Clients receive individual gain coefficients.
export function registerVoiceRoutes(app, db, secret, hub) {
    const url = process.env.LIVEKIT_URL;
    const key = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const service = url && key && apiSecret ? new RoomServiceClient(process.env.LIVEKIT_INTERNAL_URL || url.replace(/^ws/, 'http'), key, apiSecret) : null;
    const rooms = new Map();
    const leases = new Map();
    const globalModes = new Set();
    const simulations = new Map();
    const lastStates = new Map();
    const attempts = new Map();
    const prefix = 'mesa-viva-voice-';
    function authorize(request) {
        const campaignId = request.params.id;
        const cookies = parseCookies(request.headers.cookie);
        const admin = validAdminToken(secret, cookies.mesa_admin);
        const session = admin ? null : recoverSession(db, cookies.mesa_session ?? '');
        if (!admin && (!session || session.campaignId !== campaignId))
            throw new Error('voice_access_denied');
        const campaign = db.prepare('SELECT room_open roomOpen FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId);
        if (!campaign)
            throw new Error('campaign_not_found');
        if (!campaign.roomOpen)
            throw new Error('room_closed');
        return { campaignId, admin, participantId: session?.participantId ?? null, name: admin ? 'Mestre' : session.displayName, identity: admin ? `master-${campaignId}` : `player-${session.participantId}`, cookie: admin ? cookies.mesa_admin : cookies.mesa_session };
    }
    function settings(campaignId) {
        const row = db.prepare('SELECT settings_json settings FROM voice_settings WHERE campaign_id=?').get(campaignId);
        return row ? JSON.parse(row.settings) : { revision: 0, fullVolumeMeters: 3, maximumMeters: 18, curve: 'linear' };
    }
    function context(campaignId) {
        const scene = getActiveScene(db, campaignId);
        if (scene)
            scene.tokens = listSceneTokens(db, scene.id);
        return { scene, settings: settings(campaignId), observers: new Map() };
    }
    function observer(actor, scene) {
        if (!scene)
            return { observer: undefined, observers: [] };
        if (!actor.admin)
            return authorizedObserver(db, scene, actor.participantId);
        const selected = simulations.get(actor.campaignId);
        return { observers: scene.tokens, observer: selected?.sceneId === scene.id ? scene.tokens.find(token => token.id === selected.tokenId) : undefined };
    }
    function state(actor, current = context(actor.campaignId)) {
        const selectedObserver = (who) => {
            let selected = current.observers.get(who.identity);
            if (!selected) {
                selected = observer(who, current.scene);
                current.observers.set(who.identity, selected);
            }
            return selected;
        };
        const own = selectedObserver(actor);
        const global = globalModes.has(actor.campaignId);
        const gains = {};
        for (const peer of leases.values()) {
            if (peer.campaignId !== actor.campaignId || peer.identity === actor.identity)
                continue;
            let gain = 0;
            // The master's voice is global even when listening through a simulated token.
            if (peer.admin || global || (actor.admin && !own.observer))
                gain = 1;
            else {
                const other = selectedObserver(peer).observer;
                if (own.observer && other && current.scene) {
                    const distance = measureMapPath([snapMapPoint(own.observer, current.scene), snapMapPoint(other, current.scene)], current.scene, 'euclidean').total;
                    gain = attenuation(distance, current.settings.fullVolumeMeters, current.settings.maximumMeters);
                    if (current.settings.curve === 'squared')
                        gain *= gain;
                    else if (current.settings.curve === 'smooth')
                        gain = gain * gain * (3 - 2 * gain);
                }
            }
            gains[peer.identity] = Math.round(gain * 10000) / 10000;
        }
        return { campaignId: actor.campaignId, room: rooms.get(actor.campaignId) ?? null, serverAt: Date.now(), admin: actor.admin, mode: global ? 'global' : 'distance', settings: current.settings, canSpeak: actor.admin || global || Boolean(own.observer), observerId: own.observer?.id ?? null, observerName: own.observer?.name ?? null, observers: own.observers.map(token => ({ id: token.id, name: token.name })), gains };
    }
    function invalidate(campaignId) {
        const old = rooms.get(campaignId);
        rooms.delete(campaignId);
        globalModes.delete(campaignId);
        simulations.delete(campaignId);
        for (const [id, lease] of leases)
            if (lease.campaignId === campaignId) {
                leases.delete(id);
                lastStates.delete(id);
            }
        // Rotate the entire room: self-hosted LiveKit does not revoke previously issued JWTs.
        // Old credentials cannot enter the new generation, even if they recreate the old room.
        if (old && service)
            void service.deleteRoom(old).catch(() => { });
    }
    function fail(reply, error) {
        const code = error instanceof Error ? error.message : '';
        const status = { voice_access_denied: 403, campaign_not_found: 404, room_closed: 409, voice_rate_limit: 429, voice_not_configured: 503, invalid_voice_settings: 400, voice_conflict: 409, observer_not_allowed: 403 };
        return reply.code(status[code] ?? 503).send({ error: status[code] ? code : 'voice_unavailable' });
    }
    app.get('/api/campaigns/:id/voice', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            return { configured: Boolean(service), ...state(actor) };
        }
        catch (error) {
            return fail(reply, error);
        }
    });
    app.put('/api/campaigns/:id/voice/settings', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            if (!actor.admin)
                throw new Error('voice_access_denied');
            const body = request.body;
            if (!body || !Number.isFinite(body.fullVolumeMeters) || !Number.isFinite(body.maximumMeters) || body.fullVolumeMeters < 0 || body.maximumMeters > 1000 || body.maximumMeters <= body.fullVolumeMeters || !['linear', 'smooth', 'squared'].includes(body.curve ?? '') || !['distance', 'global'].includes(body.mode ?? ''))
                throw new Error('invalid_voice_settings');
            const previous = settings(actor.campaignId);
            if (body.revision !== previous.revision)
                throw new Error('voice_conflict');
            const next = { revision: previous.revision + 1, fullVolumeMeters: body.fullVolumeMeters, maximumMeters: body.maximumMeters, curve: body.curve };
            db.prepare('INSERT INTO voice_settings(campaign_id,settings_json) VALUES (?,?) ON CONFLICT(campaign_id) DO UPDATE SET settings_json=excluded.settings_json').run(actor.campaignId, JSON.stringify(next));
            if (body.mode === 'global')
                globalModes.add(actor.campaignId);
            else
                globalModes.delete(actor.campaignId);
            return state(actor);
        }
        catch (error) {
            return fail(reply, error);
        }
    });
    app.put('/api/campaigns/:id/voice/observer', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            const scene = context(actor.campaignId).scene;
            const tokenId = request.body?.tokenId;
            if (actor.admin && tokenId === null)
                simulations.delete(actor.campaignId);
            else {
                if (!scene || typeof tokenId !== 'string')
                    throw new Error('observer_not_allowed');
                if (actor.admin) {
                    if (!scene.tokens.some(token => token.id === tokenId))
                        throw new Error('observer_not_allowed');
                    simulations.set(actor.campaignId, { sceneId: scene.id, tokenId });
                }
                else {
                    chooseObserver(db, scene.id, actor.participantId, tokenId);
                    hub.sceneTokensChanged(scene.id);
                }
            }
            return state(actor);
        }
        catch (error) {
            return fail(reply, error);
        }
    });
    app.post('/api/campaigns/:id/voice/join', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            if (!service || !url || !key || !apiSecret)
                throw new Error('voice_not_configured');
            const now = Date.now();
            if ((attempts.get(actor.identity) ?? 0) > now - 3000)
                throw new Error('voice_rate_limit');
            attempts.set(actor.identity, now);
            const room = rooms.get(actor.campaignId) ?? `${prefix}${randomUUID()}`;
            rooms.set(actor.campaignId, room);
            await service.createRoom({ name: room, emptyTimeout: 60, maxParticipants: 32 });
            // Recheck after network I/O: a close/revocation may have happened meanwhile.
            authorize(request);
            if (rooms.get(actor.campaignId) !== room)
                throw new Error('voice_unavailable');
            const token = new AccessToken(key, apiSecret, { identity: actor.identity, name: actor.name, ttl: 30 });
            token.addGrant({ roomJoin: true, room, canPublish: state(actor).canSpeak, canPublishSources: [TrackSource.MICROPHONE], canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false, roomRecord: false });
            leases.set(actor.identity, { campaignId: actor.campaignId, room, token: actor.cookie, admin: actor.admin, identity: actor.identity, participantId: actor.participantId });
            return { url, token: await token.toJwt(), room, state: state(actor) };
        }
        catch (error) {
            return fail(reply, error);
        }
    });
    let checking = false;
    const timer = setInterval(async () => {
        if (!service || checking)
            return;
        checking = true;
        try {
            for (const lease of leases.values()) {
                const campaign = db.prepare('SELECT room_open roomOpen FROM campaigns WHERE id=? AND archived_at IS NULL').get(lease.campaignId);
                const session = lease.admin ? null : recoverSession(db, lease.token);
                if (!campaign?.roomOpen || (lease.admin ? !validAdminToken(secret, lease.token) : !session || session.campaignId !== lease.campaignId))
                    invalidate(lease.campaignId);
            }
            for (const room of await service.listRooms())
                if (room.name.startsWith(prefix) && ![...rooms.values()].includes(room.name))
                    await service.deleteRoom(room.name);
            for (const [id, stamp] of attempts)
                if (stamp < Date.now() - 60000)
                    attempts.delete(id);
        }
        catch { /* LiveKit outage: refuse new joins; retry administrative cleanup in 5 seconds. */ }
        finally {
            checking = false;
        }
    }, 5000);
    timer.unref();
    const gainsTimer = setInterval(() => {
        const contexts = new Map();
        for (const lease of leases.values()) {
            let current = contexts.get(lease.campaignId);
            if (!current) {
                current = context(lease.campaignId);
                contexts.set(lease.campaignId, current);
            }
            const incoming = state(lease, current);
            const json = JSON.stringify({ ...incoming, serverAt: 0 });
            const last = lastStates.get(lease.identity);
            if (!last || last.json !== json || Date.now() - last.sentAt >= 1000) {
                hub.voiceChanged(lease.campaignId, lease.participantId, incoming);
                lastStates.set(lease.identity, { json, sentAt: Date.now() });
            }
        }
    }, 200);
    gainsTimer.unref();
    let permissionsChecking = false;
    const permissionsTimer = setInterval(async () => {
        if (!service || permissionsChecking)
            return;
        permissionsChecking = true;
        try {
            for (const [campaignId, room] of rooms) {
                const current = context(campaignId);
                for (const participant of await service.listParticipants(room)) {
                    const lease = leases.get(participant.identity);
                    if (!lease || lease.room !== room) {
                        await service.removeParticipant(room, participant.identity);
                        continue;
                    }
                    const canPublish = state(lease, current).canSpeak;
                    if (participant.permission?.canPublish !== canPublish)
                        await service.updateParticipant(room, participant.identity, { permission: { ...participant.permission, canPublish, canSubscribe: true, canPublishData: false, canPublishSources: [TrackSource.MICROPHONE] } });
                }
            }
        }
        catch { /* Retry after an SFU outage; UI also fails closed on stale gain heartbeats. */ }
        finally {
            permissionsChecking = false;
        }
    }, 1000);
    permissionsTimer.unref();
    app.addHook('onClose', async () => { clearInterval(timer); clearInterval(gainsTimer); clearInterval(permissionsTimer); if (service)
        await Promise.allSettled([...rooms.values()].map(room => service.deleteRoom(room))); });
    return { invalidate };
}
