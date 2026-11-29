import { randomUUID } from 'node:crypto';
import { recoverSession } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';
import { publicSoundState } from './soundVisibility.js';
export function registerSoundRoutes(app, db, secret, hub) {
    const shortEffects = new Map();
    const mimeTypes = ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/x-m4a'];
    app.addContentTypeParser(mimeTypes, { parseAs: 'buffer', bodyLimit: 25 * 1024 * 1024 }, (_request, body, done) => done(null, body));
    function authorize(request, master = false) {
        const campaignId = request.params.id;
        const campaign = db.prepare('SELECT room_open roomOpen FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId);
        if (!campaign)
            throw new Error('campaign_not_found');
        const cookies = parseCookies(request.headers.cookie);
        const admin = validAdminToken(secret, cookies.mesa_admin);
        const session = admin ? null : recoverSession(db, cookies.mesa_session ?? '');
        if ((!admin && master) || (!admin && (!session || session.campaignId !== campaignId)))
            throw new Error('sound_access_denied');
        return { campaignId, admin, roomOpen: Boolean(campaign.roomOpen) };
    }
    function state(campaignId) {
        const row = db.prepare('SELECT state_json state FROM sound_state WHERE campaign_id=?').get(campaignId);
        const result = row ? JSON.parse(row.state) : { campaignId, revision: 0, effectEpoch: 0, serverAt: Date.now(), music: null, ambients: [] };
        result.effectEpoch ??= 0;
        result.serverAt = Date.now();
        return result;
    }
    function position(track) { const elapsed = track.offset + (track.paused ? 0 : Math.max(0, Date.now() - track.startedAt) / 1000); return track.loop ? elapsed % track.asset.duration : elapsed; }
    function asset(campaignId, id) {
        const result = db.prepare('SELECT id,name,kind,mime,duration,bytes,tags_json tagsJson,archived,revision FROM sound_assets WHERE id=? AND campaign_id=?').get(id, campaignId);
        if (!result)
            throw new Error('sound_not_found');
        const { tagsJson, archived, ...metadata } = result;
        return { ...metadata, archived: Boolean(archived), tags: JSON.parse(tagsJson) };
    }
    function library(campaignId) {
        const rows = db.prepare('SELECT id,name,kind,mime,duration,bytes,tags_json tagsJson,archived,revision FROM sound_assets WHERE campaign_id=? ORDER BY created_at DESC').all(campaignId);
        return rows.map(({ tagsJson, archived, ...row }) => ({ ...row, archived: Boolean(archived), tags: JSON.parse(tagsJson) }));
    }
    function saveState(current) {
        db.prepare('INSERT INTO sound_state(campaign_id,state_json) VALUES (?,?) ON CONFLICT(campaign_id) DO UPDATE SET state_json=excluded.state_json').run(current.campaignId, JSON.stringify(current));
    }
    function switchMusic(current, selected, when, transition, loop = false, volume = current.music?.volume ?? 1) {
        const previous = current.music;
        const duration = previous && !previous.paused ? Math.max(0, Math.min(transition, previous.asset.duration / 2, selected.duration / 2, previous.loop ? transition : previous.asset.duration - previous.offset - (when - previous.startedAt) / 1000)) : 0;
        current.fade = duration > 0 && previous ? { track: previous, startedAt: when, duration } : null;
        current.music = { id: randomUUID(), asset: selected, startedAt: when, offset: 0, paused: false, loop, volume, fadeInSeconds: duration };
    }
    function advance(current, when) {
        const queue = current.queue;
        if (!queue?.assetIds.length) {
            current.music = null;
            current.fade = null;
            return;
        }
        const next = queue.index + 1;
        if (next >= queue.assetIds.length && !queue.repeat) {
            current.music = null;
            current.fade = null;
            current.queue = null;
            return;
        }
        queue.index = next % queue.assetIds.length;
        switchMusic(current, asset(current.campaignId, queue.assetIds[queue.index]), when, queue.transitionSeconds);
    }
    function settle(current) {
        let changed = false;
        const now = Date.now();
        if (current.fade && now >= current.fade.startedAt + current.fade.duration * 1000) {
            current.fade = null;
            changed = true;
        }
        for (let steps = 0; steps < 202 && current.music && !current.music.paused && !current.music.loop; steps++) {
            const queue = current.queue;
            if (queue?.repeat && current.music.offset === 0 && now - current.music.startedAt >= current.music.asset.duration * 1000) {
                const durations = queue.assetIds.map(id => asset(current.campaignId, id).duration);
                const cycle = durations.reduce((sum, duration, index) => sum + duration - Math.min(queue.transitionSeconds, duration / 2, durations[(index + 1) % durations.length] / 2), 0) * 1000;
                const count = Math.floor((now - current.music.startedAt) / cycle);
                if (count > 0 && Number.isFinite(count)) {
                    current.music.startedAt += count * cycle;
                    current.fade = null;
                    changed = true;
                }
            }
            const nextIndex = queue ? (queue.index + 1) % queue.assetIds.length : 0;
            const next = queue && (queue.repeat || queue.index + 1 < queue.assetIds.length) ? asset(current.campaignId, queue.assetIds[nextIndex]) : null;
            const transition = next && queue ? Math.min(queue.transitionSeconds, current.music.asset.duration / 2, next.duration / 2, Math.max(0, current.music.asset.duration - current.music.offset)) : 0;
            const boundary = current.music.startedAt + (current.music.asset.duration - current.music.offset - transition) * 1000;
            if (now < boundary)
                break;
            if (next)
                advance(current, boundary);
            else {
                current.music = null;
                current.queue = null;
                current.fade = null;
            }
            changed = true;
        }
        if (changed) {
            current.revision++;
            current.serverAt = now;
            saveState(current);
            hub.soundChanged(current);
        }
        return current;
    }
    function playlists(campaignId) {
        return db.prepare('SELECT playlist_json playlist FROM sound_playlists WHERE campaign_id=? ORDER BY rowid DESC').all(campaignId).map(row => JSON.parse(row.playlist));
    }
    function startPlaylist(current, playlist) {
        current.queue = { name: playlist.name, assetIds: [...playlist.assetIds], index: 0, repeat: playlist.repeat, transitionSeconds: playlist.transitionSeconds };
        switchMusic(current, asset(current.campaignId, playlist.assetIds[0]), Date.now(), playlist.transitionSeconds);
    }
    function sceneSettings(campaignId, sceneId) {
        if (!db.prepare('SELECT id FROM scenes WHERE id=? AND campaign_id=?').get(sceneId, campaignId))
            throw new Error('scene_not_found');
        const row = db.prepare('SELECT playlist_id playlistId,autoplay,revision FROM scene_sound_settings WHERE scene_id=?').get(sceneId);
        return { sceneId, playlistId: row?.playlistId ?? null, autoplay: Boolean(row?.autoplay), revision: row?.revision ?? 0 };
    }
    const statuses = { campaign_not_found: 404, sound_access_denied: 403, sound_not_found: 404, invalid_sound: 400, sound_limit: 409, sound_conflict: 409, sound_command_conflict: 409, room_closed: 409, sound_ambient_limit: 409, sound_effect_limit: 429 };
    function failure(error) { const code = error.message; return { status: statuses[code] ?? 500, error: statuses[code] ? code : 'unknown_error' }; }
    Object.assign(statuses, { sound_file_invalid: 400, sound_name_invalid: 400, sound_duration_invalid: 400, sound_format_invalid: 400 });
    Object.assign(statuses, { sound_playlist_invalid: 400, sound_playlist_conflict: 409, sound_playlist_limit: 409 });
    Object.assign(statuses, { sound_asset_conflict: 409, sound_asset_in_use: 409, sound_metadata_invalid: 400, scene_not_found: 404, sound_scene_conflict: 409 });
    function cleanup() { for (const [id, effect] of shortEffects)
        if (effect.expires <= Date.now())
            shortEffects.delete(id); }
    const cleanupTimer = setInterval(cleanup, 10000);
    cleanupTimer.unref();
    const queueTimer = setInterval(() => {
        const rows = db.prepare('SELECT s.campaign_id campaignId FROM sound_state s JOIN campaigns c ON c.id=s.campaign_id WHERE c.room_open=1 AND c.archived_at IS NULL').all();
        for (const row of rows)
            settle(state(row.campaignId));
    }, 250);
    queueTimer.unref();
    app.addHook('onClose', async () => { clearInterval(cleanupTimer); clearInterval(queueTimer); shortEffects.clear(); });
    app.get('/api/campaigns/:id/sounds', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request);
            if (!actor.admin && !actor.roomOpen)
                return { state: { campaignId: actor.campaignId, revision: state(actor.campaignId).revision, effectEpoch: state(actor.campaignId).effectEpoch, serverAt: Date.now(), music: null, ambients: [] }, assets: [] };
            const current = actor.roomOpen ? settle(state(actor.campaignId)) : state(actor.campaignId);
            const sceneId = request.query.sceneId;
            if (sceneId && !actor.admin)
                throw new Error('sound_access_denied');
            return { state: actor.admin ? current : publicSoundState(current), playlists: actor.admin ? playlists(actor.campaignId) : [], assets: actor.admin ? library(actor.campaignId) : [], ...(actor.admin && sceneId ? { sceneSettings: sceneSettings(actor.campaignId, sceneId) } : {}) };
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.put('/api/campaigns/:id/sounds/playlists/:playlistId', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request, true);
            const id = request.params.playlistId;
            const body = request.body;
            if (!/^[\w-]{16,80}$/.test(id) || !body || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100 || !Array.isArray(body.assetIds) || !body.assetIds.length || body.assetIds.length > 200 || !body.assetIds.every(id => { if (typeof id !== 'string')
                return false; const item = asset(actor.campaignId, id); return item.kind === 'music' && (body.archived || !item.archived); }) || typeof body.repeat !== 'boolean' || typeof body.archived !== 'boolean' || !Number.isInteger(body.revision) || !Number.isFinite(body.transitionSeconds) || body.transitionSeconds < 0 || body.transitionSeconds > 15)
                throw new Error('sound_playlist_invalid');
            const previous = playlists(actor.campaignId).find(item => item.id === id);
            const content = { id, name: body.name.trim(), assetIds: body.assetIds, repeat: body.repeat, transitionSeconds: body.transitionSeconds, archived: body.archived };
            if ((previous?.revision ?? 0) !== body.revision) {
                if (previous && JSON.stringify({ ...previous, revision: undefined }) === JSON.stringify({ ...content, revision: undefined }))
                    return { playlist: previous };
                throw new Error('sound_playlist_conflict');
            }
            if (!previous && playlists(actor.campaignId).length >= 100)
                throw new Error('sound_playlist_limit');
            const result = { ...content, revision: body.revision + 1 };
            const saved = db.prepare('INSERT INTO sound_playlists(id,campaign_id,playlist_json) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET playlist_json=excluded.playlist_json WHERE campaign_id=excluded.campaign_id').run(id, actor.campaignId, JSON.stringify(result));
            if (!saved.changes)
                throw new Error('sound_playlist_conflict');
            hub.soundLibraryChanged(actor.campaignId);
            return { playlist: result };
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.patch('/api/campaigns/:id/sounds/assets/:assetId', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request, true);
            const id = request.params.assetId;
            const previous = asset(actor.campaignId, id);
            const body = request.body;
            if (!body || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 100 || !['music', 'effect', 'ambient'].includes(body.kind) || !Array.isArray(body.tags) || body.tags.length > 20 || !body.tags.every(tag => typeof tag === 'string' && tag.trim().length > 0 && tag.length <= 40) || typeof body.archived !== 'boolean' || !Number.isInteger(body.revision))
                throw new Error('sound_metadata_invalid');
            const tags = [...new Set(body.tags.map(tag => tag.trim()))];
            const name = body.name.trim();
            if (previous.revision !== body.revision) {
                if (previous.name === name && previous.kind === body.kind && previous.archived === body.archived && JSON.stringify(previous.tags) === JSON.stringify(tags))
                    return { asset: previous };
                throw new Error('sound_asset_conflict');
            }
            if (body.archived || previous.kind !== body.kind) {
                const current = state(actor.campaignId);
                cleanup();
                const used = current.music?.asset.id === id || current.fade?.track.asset.id === id || current.ambients.some(track => track.asset.id === id) || current.queue?.assetIds.includes(id) || playlists(actor.campaignId).some(list => !list.archived && list.assetIds.includes(id)) || [...shortEffects.values()].some(item => item.campaignId === actor.campaignId && item.track.asset.id === id);
                if (used)
                    throw new Error('sound_asset_in_use');
            }
            const result = db.prepare('UPDATE sound_assets SET name=?,kind=?,tags_json=?,archived=?,revision=revision+1 WHERE id=? AND campaign_id=? AND revision=?').run(name, body.kind, JSON.stringify(tags), body.archived ? 1 : 0, id, actor.campaignId, body.revision);
            if (!result.changes)
                throw new Error('sound_asset_conflict');
            hub.soundLibraryChanged(actor.campaignId);
            return { asset: asset(actor.campaignId, id) };
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.put('/api/campaigns/:id/sounds/scenes/:sceneId', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request, true);
            const sceneId = request.params.sceneId;
            const previous = sceneSettings(actor.campaignId, sceneId);
            const body = request.body;
            if (!body || typeof body.autoplay !== 'boolean' || !Number.isInteger(body.revision) || (body.playlistId !== null && typeof body.playlistId !== 'string') || (body.autoplay && !body.playlistId) || (body.playlistId && !playlists(actor.campaignId).some(list => list.id === body.playlistId && !list.archived)))
                throw new Error('sound_playlist_invalid');
            if (previous.revision !== body.revision) {
                if (previous.playlistId === body.playlistId && previous.autoplay === body.autoplay)
                    return { settings: previous };
                throw new Error('sound_scene_conflict');
            }
            db.prepare('INSERT INTO scene_sound_settings(scene_id,playlist_id,autoplay,revision) VALUES (?,?,?,?) ON CONFLICT(scene_id) DO UPDATE SET playlist_id=excluded.playlist_id,autoplay=excluded.autoplay,revision=excluded.revision').run(sceneId, body.playlistId, body.autoplay ? 1 : 0, previous.revision + 1);
            hub.soundLibraryChanged(actor.campaignId);
            return { settings: sceneSettings(actor.campaignId, sceneId) };
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.post('/api/campaigns/:id/sounds/assets', { bodyLimit: 25 * 1024 * 1024 }, async (request, reply) => {
        try {
            const actor = authorize(request, true);
            const query = request.query;
            const file = request.body;
            const mime = String(request.headers['content-type']).split(';')[0] ?? '';
            const duration = Number(query.duration);
            const name = query.name?.trim() ?? '';
            if (!Buffer.isBuffer(file) || !file.length || file.length > 25 * 1024 * 1024)
                throw new Error('sound_file_invalid');
            if (!name || name.length > 100)
                throw new Error('sound_name_invalid');
            if (!Number.isFinite(duration) || duration <= 0 || duration > 7200)
                throw new Error('sound_duration_invalid');
            if (!['music', 'effect', 'ambient'].includes(query.kind ?? '') || typeof query.assetId !== 'string' || !/^[\w-]{16,80}$/.test(query.assetId))
                throw new Error('invalid_sound');
            if (!mimeTypes.includes(mime))
                throw new Error('sound_format_invalid');
            const wav = file.subarray(0, 4).toString() === 'RIFF' && file.subarray(8, 12).toString() === 'WAVE';
            const ogg = file.subarray(0, 4).toString() === 'OggS';
            const mp3 = file.subarray(0, 3).toString() === 'ID3' || (file[0] === 255 && ((file[1] ?? 0) & 224) === 224);
            // Extension/MIME may be wrong: downloadable AAC tracks are often named .mp3.
            const mp4 = file.length >= 16 && file.subarray(4, 8).toString() === 'ftyp';
            const detectedMime = wav ? 'audio/wav' : ogg ? 'audio/ogg' : mp3 ? 'audio/mpeg' : mp4 ? 'audio/mp4' : null;
            if (!detectedMime)
                throw new Error('sound_format_invalid');
            const previous = db.prepare('SELECT campaign_id campaignId,file FROM sound_assets WHERE id=?').get(query.assetId);
            if (previous) {
                if (previous.campaignId !== actor.campaignId || !Buffer.from(previous.file).equals(file))
                    throw new Error('sound_command_conflict');
                return { asset: asset(actor.campaignId, query.assetId) };
            }
            const used = db.prepare('SELECT COUNT(*) count,COALESCE(SUM(bytes),0) bytes FROM sound_assets WHERE campaign_id=?').get(actor.campaignId);
            if (used.count >= 200 || used.bytes + file.length > 500 * 1024 * 1024)
                throw new Error('sound_limit');
            db.prepare('INSERT INTO sound_assets(id,campaign_id,name,kind,mime,duration,bytes,file,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(query.assetId, actor.campaignId, name, query.kind, detectedMime, duration, file.length, file, new Date().toISOString());
            hub.soundLibraryChanged(actor.campaignId);
            return { asset: asset(actor.campaignId, query.assetId) };
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.get('/api/campaigns/:id/sounds/assets/:assetId/file', async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        reply.header('x-content-type-options', 'nosniff');
        try {
            const actor = authorize(request);
            const id = request.params.assetId;
            if (!actor.admin) {
                const current = state(actor.campaignId);
                cleanup();
                const playing = current.music?.asset.id === id || (current.fade?.track.asset.id === id && Date.now() < current.fade.startedAt + current.fade.duration * 1000) || current.ambients.some(track => track.asset.id === id) || [...shortEffects.values()].some(item => item.campaignId === actor.campaignId && item.track.asset.id === id);
                if (!actor.roomOpen || !playing)
                    throw new Error('sound_not_found');
            }
            const metadata = asset(actor.campaignId, id);
            const row = db.prepare('SELECT file FROM sound_assets WHERE id=? AND campaign_id=?').get(id, actor.campaignId);
            const buffer = Buffer.from(row.file);
            reply.type(metadata.mime).header('accept-ranges', 'bytes');
            const range = request.headers.range;
            if (range) {
                const match = /^bytes=(\d*)-(\d*)$/.exec(range);
                if (!match || (!match[1] && !match[2]))
                    return reply.code(416).header('content-range', `bytes */${buffer.length}`).send();
                const start = match[1] ? Number(match[1]) : Math.max(0, buffer.length - Number(match[2]));
                const end = match[1] && match[2] ? Math.min(buffer.length - 1, Number(match[2])) : buffer.length - 1;
                if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= buffer.length)
                    return reply.code(416).header('content-range', `bytes */${buffer.length}`).send();
                return reply.code(206).header('content-range', `bytes ${start}-${end}/${buffer.length}`).header('content-length', end - start + 1).send(buffer.subarray(start, end + 1));
            }
            return reply.header('content-length', buffer.length).send(buffer);
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    app.post('/api/campaigns/:id/sounds/control', async (request, reply) => {
        reply.header('cache-control', 'no-store');
        try {
            const actor = authorize(request, true);
            const body = request.body;
            if (!body || typeof body.commandId !== 'string' || !/^[\w-]{16,80}$/.test(body.commandId) || !Number.isInteger(body.revision) || !['music', 'pause', 'resume', 'stop-music', 'effect', 'stop-effect', 'stop-all', 'volume', 'playlist', 'next', 'enqueue', 'queue-remove', 'queue-move', 'queue-clear'].includes(body.action) || (body.loop !== undefined && typeof body.loop !== 'boolean') || (body.volume !== undefined && (!Number.isFinite(body.volume) || body.volume < 0 || body.volume > 1)) || (body.transitionSeconds !== undefined && (!Number.isFinite(body.transitionSeconds) || body.transitionSeconds < 0 || body.transitionSeconds > 15)))
                throw new Error('invalid_sound');
            const payload = JSON.stringify(body);
            const previous = db.prepare('SELECT request_json request FROM sound_commands WHERE campaign_id=? AND command_id=?').get(actor.campaignId, body.commandId);
            if (previous) {
                if (previous.request !== payload)
                    throw new Error('sound_command_conflict');
                return { state: state(actor.campaignId) };
            }
            if (!actor.roomOpen && body.action !== 'stop-all')
                throw new Error('room_closed');
            const current = actor.roomOpen ? settle(state(actor.campaignId)) : state(actor.campaignId);
            if (body.revision !== current.revision)
                throw new Error('sound_conflict');
            let effect = null;
            if (body.action === 'music' || body.action === 'effect') {
                if (typeof body.assetId !== 'string')
                    throw new Error('invalid_sound');
                const selected = asset(actor.campaignId, body.assetId);
                if (selected.archived)
                    throw new Error('sound_not_found');
                if ((body.action === 'music') !== (selected.kind === 'music'))
                    throw new Error('invalid_sound');
                const track = { id: randomUUID(), asset: selected, startedAt: Date.now(), offset: 0, paused: false, loop: Boolean(body.loop), volume: body.volume ?? 1 };
                if (body.action === 'music') {
                    current.queue = null;
                    switchMusic(current, selected, Date.now(), body.transitionSeconds ?? 0, Boolean(body.loop), body.volume ?? 1);
                }
                else if (track.loop) {
                    if (current.ambients.length >= 12)
                        throw new Error('sound_ambient_limit');
                    current.ambients.push(track);
                }
                else {
                    cleanup();
                    if ([...shortEffects.values()].filter(item => item.campaignId === actor.campaignId).length >= 32)
                        throw new Error('sound_effect_limit');
                    effect = track;
                }
            }
            else if (body.action === 'playlist') {
                const playlist = playlists(actor.campaignId).find(item => item.id === body.playlistId && !item.archived);
                if (!playlist)
                    throw new Error('sound_playlist_invalid');
                startPlaylist(current, playlist);
            }
            else if (body.action === 'enqueue') {
                if (typeof body.assetId !== 'string')
                    throw new Error('invalid_sound');
                const selected = asset(actor.campaignId, body.assetId);
                if (selected.archived)
                    throw new Error('sound_not_found');
                if (selected.kind !== 'music')
                    throw new Error('invalid_sound');
                if (current.queue) {
                    if (current.queue.assetIds.length >= 200)
                        throw new Error('sound_playlist_limit');
                    current.queue.assetIds.push(selected.id);
                }
                else if (current.music) {
                    current.music.offset = position(current.music);
                    current.music.startedAt = Date.now();
                    current.music.loop = false;
                    current.queue = { name: 'Fila avulsa', assetIds: [current.music.asset.id, selected.id], index: 0, repeat: false, transitionSeconds: body.transitionSeconds ?? 0 };
                }
                else {
                    current.queue = { name: 'Fila avulsa', assetIds: [selected.id], index: 0, repeat: false, transitionSeconds: body.transitionSeconds ?? 0 };
                    switchMusic(current, selected, Date.now(), 0);
                }
            }
            else if (body.action === 'next')
                advance(current, Date.now());
            else if (body.action === 'queue-clear')
                current.queue = null;
            else if (body.action === 'queue-remove' || body.action === 'queue-move') {
                const queue = current.queue;
                const index = body.index;
                if (!queue || !Number.isInteger(index) || index <= queue.index || index >= queue.assetIds.length)
                    throw new Error('invalid_sound');
                if (body.action === 'queue-remove')
                    queue.assetIds.splice(index, 1);
                else {
                    const target = body.target;
                    if (!Number.isInteger(target) || target <= queue.index || target >= queue.assetIds.length)
                        throw new Error('invalid_sound');
                    const [id] = queue.assetIds.splice(index, 1);
                    queue.assetIds.splice(target, 0, id);
                }
            }
            else if (body.action === 'pause' && current.music) {
                current.music.offset = position(current.music);
                current.music.paused = true;
                current.music.fadeInSeconds = 0;
                current.fade = null;
            }
            else if (body.action === 'resume' && current.music?.paused) {
                current.music.startedAt = Date.now();
                current.music.paused = false;
            }
            else if (body.action === 'stop-music') {
                current.music = null;
                current.queue = null;
                current.fade = null;
            }
            else if (body.action === 'stop-effect')
                current.ambients = current.ambients.filter(track => track.id !== body.instanceId);
            else if (body.action === 'stop-all') {
                current.music = null;
                current.ambients = [];
                current.effectEpoch++;
                current.queue = null;
                current.fade = null;
            }
            else if (body.action === 'volume') {
                const track = current.music?.id === body.instanceId ? current.music : current.ambients.find(item => item.id === body.instanceId);
                if (!track || body.volume === undefined)
                    throw new Error('invalid_sound');
                track.volume = body.volume;
            }
            current.revision++;
            current.serverAt = Date.now();
            db.exec('BEGIN');
            try {
                db.prepare('INSERT INTO sound_state(campaign_id,state_json) VALUES (?,?) ON CONFLICT(campaign_id) DO UPDATE SET state_json=excluded.state_json').run(actor.campaignId, JSON.stringify(current));
                db.prepare('INSERT INTO sound_commands(campaign_id,command_id,request_json) VALUES (?,?,?)').run(actor.campaignId, body.commandId, payload);
                db.exec('COMMIT');
            }
            catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
            if (body.action === 'stop-all')
                for (const [id, item] of shortEffects)
                    if (item.campaignId === actor.campaignId)
                        shortEffects.delete(id);
            if (effect)
                shortEffects.set(effect.id, { campaignId: actor.campaignId, track: effect, expires: Date.now() + effect.asset.duration * 1000 + 5000 });
            hub.soundChanged(current);
            if (effect)
                hub.soundEffect(actor.campaignId, effect);
            return { state: current };
        }
        catch (error) {
            const result = failure(error);
            return reply.code(result.status).send({ error: result.error });
        }
    });
    function stop(campaignId) {
        const current = state(campaignId);
        current.music = null;
        current.ambients = [];
        current.revision++;
        current.effectEpoch++;
        current.queue = null;
        current.fade = null;
        db.prepare('INSERT INTO sound_state(campaign_id,state_json) VALUES (?,?) ON CONFLICT(campaign_id) DO UPDATE SET state_json=excluded.state_json').run(campaignId, JSON.stringify(current));
        for (const [id, item] of shortEffects)
            if (item.campaignId === campaignId)
                shortEffects.delete(id);
        hub.soundChanged(current);
    }
    function sceneActivated(sceneId) {
        const scene = db.prepare('SELECT s.campaign_id campaignId FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND s.status=\'active\' AND c.room_open=1 AND c.archived_at IS NULL').get(sceneId);
        if (!scene)
            return;
        const settings = sceneSettings(scene.campaignId, sceneId);
        if (!settings.autoplay || !settings.playlistId)
            return;
        const playlist = playlists(scene.campaignId).find(list => list.id === settings.playlistId && !list.archived);
        if (!playlist)
            return;
        const current = settle(state(scene.campaignId));
        startPlaylist(current, playlist);
        current.revision++;
        current.serverAt = Date.now();
        saveState(current);
        hub.soundChanged(current);
    }
    function prepareRemoval(campaignId) {
        // Capture the revision before the campaign is deleted; clients reject older
        // states. Publish the stop only after the database transaction succeeds.
        const current = state(campaignId);
        current.music = null;
        current.ambients = [];
        current.queue = null;
        current.fade = null;
        current.revision++;
        current.effectEpoch++;
        current.serverAt = Date.now();
        return () => {
            for (const [id, item] of shortEffects)
                if (item.campaignId === campaignId)
                    shortEffects.delete(id);
            hub.soundChanged(current);
        };
    }
    return { stop, prepareRemoval, sceneActivated };
}
