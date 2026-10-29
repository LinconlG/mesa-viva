import { Server } from 'socket.io';
import { listCampaigns, listCharacters, listJoinRequests, listParticipants, recoverSession, getCharacterSheet } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';
import { getActiveScene, getPlayerActiveScene, listSceneTokens } from './scenes.js';
import { readLighting } from './lighting.js';
import { readCombat, playerCombat } from './combat.js';
import { randomUUID } from 'node:crypto';
import { publicSoundState, publicSoundTrack } from './soundVisibility.js';
export function attachRealtime(options) {
    const { db, adminSecret } = options;
    const io = new Server(options.server, { serveClient: false });
    const presence = new Map();
    let closed = false;
    const previewTimers = new Map();
    function readTableAreas(sceneId) {
        const row = db.prepare('SELECT areas_json areas FROM scene_table_areas WHERE scene_id=?').get(sceneId);
        return row ? JSON.parse(row.areas) : [];
    }
    function onlineParticipantIds(campaignId) {
        return [...(presence.get(campaignId)?.keys() ?? [])];
    }
    function snapshot(campaignId) {
        return {
            campaignId,
            requests: listJoinRequests(db, campaignId),
            participants: listParticipants(db, campaignId),
            characters: listCharacters(db, campaignId),
            onlineParticipantIds: onlineParticipantIds(campaignId)
        };
    }
    function emitPresence(campaignId) {
        if (closed)
            return;
        io.to(`campaign:${campaignId}`).emit('campaign:presence', { campaignId, onlineParticipantIds: onlineParticipantIds(campaignId) });
    }
    function accessChanged(campaignId) {
        if (closed)
            return;
        io.to(`admin:campaign:${campaignId}`).emit('campaign:access', snapshot(campaignId));
        campaignsChanged();
    }
    function campaignsChanged() {
        if (closed)
            return;
        io.to('admins').emit('campaigns:updated', listCampaigns(db));
    }
    function emitPlayerScenes(campaignId) {
        for (const socket of io.sockets.sockets.values()) {
            if (socket.data.role === 'participant' && socket.data.campaignId === campaignId) {
                const scene = getPlayerActiveScene(db, campaignId, socket.data.participantId);
                socket.emit('scene:active', scene);
                if (scene)
                    socket.emit('combat:state', playerCombat(db, scene, socket.data.participantId));
            }
        }
    }
    function sceneChanged(campaignId) {
        if (closed)
            return;
        const scene = getActiveScene(db, campaignId);
        if (scene)
            scene.tokens = listSceneTokens(db, scene.id);
        io.to(`admin:campaign:${campaignId}`).emit('scene:active', scene);
        if (scene)
            io.to(`admin:campaign:${campaignId}`).emit('combat:state', readCombat(db, scene.id));
        emitPlayerScenes(campaignId);
    }
    function sceneTokensChanged(sceneId) {
        if (closed)
            return;
        const scene = db.prepare('SELECT campaign_id campaignId,status FROM scenes WHERE id=?').get(sceneId);
        if (!scene)
            return;
        io.to(`admin:campaign:${scene.campaignId}`).emit('scene:tokens', { sceneId, tokens: listSceneTokens(db, sceneId), lighting: readLighting(db, sceneId) });
        io.to(`admin:campaign:${scene.campaignId}`).emit('combat:state', readCombat(db, sceneId));
        if (scene.status === 'active')
            emitPlayerScenes(scene.campaignId);
    }
    function presenceChanged(campaignId) {
        if (closed)
            return;
        emitPresence(campaignId);
        io.to(`admin:campaign:${campaignId}`).emit('campaign:access', snapshot(campaignId));
        campaignsChanged();
    }
    io.on('connection', socket => {
        const cookies = parseCookies(socket.handshake.headers.cookie);
        const isAdmin = validAdminToken(adminSecret, cookies.mesa_admin);
        if (isAdmin) {
            socket.data = { role: 'admin' };
            void socket.join('admins');
            socket.emit('session:ready', { role: 'admin' });
            socket.emit('campaigns:updated', listCampaigns(db));
        }
        else {
            const session = recoverSession(db, cookies.mesa_session ?? '');
            if (!session) {
                socket.disconnect(true);
                return;
            }
            socket.data = { role: 'participant', participantId: session.participantId, campaignId: session.campaignId };
            void socket.join(`campaign:${session.campaignId}`);
            void socket.join(`participant:${session.participantId}`);
            const users = presence.get(session.campaignId) ?? new Map();
            users.set(session.participantId, (users.get(session.participantId) ?? 0) + 1);
            presence.set(session.campaignId, users);
            socket.emit('session:ready', { role: 'participant', participantId: session.participantId, campaignId: session.campaignId, displayName: session.displayName });
            const initialScene = getPlayerActiveScene(db, session.campaignId, session.participantId);
            socket.emit('scene:active', initialScene);
            if (initialScene)
                socket.emit('combat:state', playerCombat(db, initialScene, session.participantId));
            presenceChanged(session.campaignId);
        }
        socket.on('ping', (sentAt, acknowledge) => {
            if (typeof sentAt === 'number' && typeof acknowledge === 'function')
                acknowledge(Date.now());
        });
        let lastTableCommand = 0;
        function tableScene(sceneId, writing = false) {
            if (typeof sceneId !== 'string')
                throw new Error('Cena inválida');
            const scene = db.prepare(`SELECT s.campaign_id campaignId,s.status,s.layers_json layers,c.room_open roomOpen FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL`).get(sceneId);
            if (!scene || (socket.data.role !== 'admin' && (socket.data.campaignId !== scene.campaignId || scene.status !== 'active' || !scene.roomOpen)))
                throw new Error('Cena indisponível');
            if (writing) {
                if (Date.now() - lastTableCommand < 250)
                    throw new Error('Aguarde antes de marcar novamente');
                lastTableCommand = Date.now();
                const layers = JSON.parse(scene.layers);
                if (layers.effects?.locked || layers.effects?.visible === false)
                    throw new Error('Camada Efeitos indisponível');
            }
            return scene;
        }
        function tableBroadcast(sceneId, ping) {
            const scene = tableScene(sceneId);
            for (const target of io.sockets.sockets.values()) {
                if (!target.rooms.has(`table:${sceneId}`))
                    continue;
                if (target.data.role !== 'admin' && (target.data.campaignId !== scene.campaignId || scene.status !== 'active' || !scene.roomOpen))
                    continue;
                if (ping)
                    target.emit('table:ping', ping);
                else
                    target.emit('table:areas', { sceneId, areas: readTableAreas(sceneId) });
            }
        }
        socket.on('table:watch', (sceneId, reply) => {
            if (typeof reply !== 'function')
                return;
            try {
                tableScene(sceneId);
                for (const room of socket.rooms)
                    if (room.startsWith('table:'))
                        void socket.leave(room);
                void socket.join(`table:${sceneId}`);
                reply({ ok: true, areas: readTableAreas(sceneId), authorId: socket.data.role === 'admin' ? 'admin' : socket.data.participantId, admin: socket.data.role === 'admin' });
            }
            catch (error) {
                reply({ ok: false, error: error.message });
            }
        });
        socket.on('table:area', (input, reply) => {
            if (typeof reply !== 'function')
                return;
            try {
                tableScene(input?.sceneId, true);
                const authorId = socket.data.role === 'admin' ? 'admin' : socket.data.participantId;
                const existing = readTableAreas(input.sceneId);
                const id = input.removeId ?? input.area?.id;
                const previous = existing.find(area => area.id === id);
                if (previous && previous.authorId !== authorId && socket.data.role !== 'admin')
                    throw new Error('Somente o autor ou mestre pode alterar esta área');
                let next = existing.filter(area => area.id !== id);
                if (!input.removeId) {
                    const area = input.area;
                    if (!area || typeof area.id !== 'string' || area.id.length > 80 || !['circle', 'cone', 'line', 'rectangle'].includes(area.kind) || ![area.x, area.y, area.size, area.width, area.angle].every(Number.isFinite) || area.x < 0 || area.x > 1 || area.y < 0 || area.y > 1 || area.size <= 0 || area.size > 1000 || area.width <= 0 || area.width > 1000 || Math.abs(area.angle) > 360 || !/^#[0-9a-f]{6}$/i.test(area.color))
                        throw new Error('Área inválida');
                    if (next.length >= 50)
                        throw new Error('Limite de 50 áreas por cena');
                    next = [...next, { id: area.id, sceneId: input.sceneId, authorId: previous?.authorId ?? authorId, kind: area.kind, x: area.x, y: area.y, size: area.size, width: area.width, angle: area.angle, color: area.color }];
                }
                db.prepare('INSERT INTO scene_table_areas(scene_id,areas_json) VALUES (?,?) ON CONFLICT(scene_id) DO UPDATE SET areas_json=excluded.areas_json').run(input.sceneId, JSON.stringify(next));
                tableBroadcast(input.sceneId);
                reply({ ok: true });
            }
            catch (error) {
                reply({ ok: false, error: error.message });
            }
        });
        socket.on('table:ping', (input, reply) => {
            if (typeof reply !== 'function')
                return;
            try {
                tableScene(input?.sceneId, true);
                if (![input.x, input.y].every(Number.isFinite) || input.x < 0 || input.x > 1 || input.y < 0 || input.y > 1)
                    throw new Error('Ponto inválido');
                tableBroadcast(input.sceneId, { id: randomUUID(), sceneId: input.sceneId, x: input.x, y: input.y });
                reply({ ok: true });
            }
            catch (error) {
                reply({ ok: false, error: error.message });
            }
        });
        socket.on('admin:watch', (campaignId, acknowledge) => {
            if (socket.data.role !== 'admin') {
                acknowledge?.({ ok: false, error: 'admin_required' });
                return;
            }
            const campaign = listCampaigns(db).find(item => item.id === campaignId);
            if (!campaign) {
                acknowledge?.({ ok: false, error: 'campaign_not_found' });
                return;
            }
            for (const room of [...socket.rooms]) {
                if (room.startsWith('admin:campaign:'))
                    void socket.leave(room);
                if (room.startsWith('campaign:'))
                    void socket.leave(room);
            }
            void socket.join(`admin:campaign:${campaignId}`);
            void socket.join(`campaign:${campaignId}`);
            socket.emit('campaign:access', snapshot(campaignId));
            acknowledge?.({ ok: true });
        });
        socket.on('admin:unwatch', () => {
            if (socket.data.role !== 'admin')
                return;
            for (const room of [...socket.rooms]) {
                if (room.startsWith('admin:campaign:'))
                    void socket.leave(room);
                if (room.startsWith('campaign:'))
                    void socket.leave(room);
            }
        });
        socket.on('disconnect', () => {
            if (socket.data.role !== 'participant')
                return;
            const users = presence.get(socket.data.campaignId);
            if (!users)
                return;
            const count = (users.get(socket.data.participantId) ?? 1) - 1;
            if (count > 0)
                users.set(socket.data.participantId, count);
            else
                users.delete(socket.data.participantId);
            if (users.size === 0)
                presence.delete(socket.data.campaignId);
            presenceChanged(socket.data.campaignId);
        });
    });
    return {
        voiceChanged(campaignId, participantId, state) {
            if (!closed)
                io.to(participantId ? `participant:${participantId}` : `admin:campaign:${campaignId}`).emit('voice:state', state);
        },
        soundLibraryChanged(campaignId) { if (!closed)
            io.to(`admin:campaign:${campaignId}`).emit('sound:library', { campaignId }); },
        soundChanged(state) {
            if (closed)
                return;
            io.to(`campaign:${state.campaignId}`).except('admins').emit('sound:state', publicSoundState(state));
            io.to(`admin:campaign:${state.campaignId}`).emit('sound:state', state);
        },
        soundEffect(campaignId, track) {
            if (closed)
                return;
            io.to(`campaign:${campaignId}`).except('admins').emit('sound:effect', { campaignId, track: publicSoundTrack(track) });
            io.to(`admin:campaign:${campaignId}`).emit('sound:effect', { campaignId, track });
        },
        chatCleared(campaignId) {
            io.to(`campaign:${campaignId}`).to(`admin:campaign:${campaignId}`).emit('chat:reset', { campaignId });
        },
        chatSent(message) {
            if (closed)
                return;
            let audience = io.to(`admin:campaign:${message.campaignId}`);
            if (message.visibility === 'public')
                audience = audience.to(`campaign:${message.campaignId}`);
            else if (message.recipientId)
                audience = audience.to(`participant:${message.recipientId}`);
            audience.emit('chat:message', message);
        },
        characterChanged(characterId, hitPointsChanged = false) {
            if (closed)
                return;
            const { character, sheet } = getCharacterSheet(db, characterId);
            let sheetAudience = io.to(`admin:campaign:${character.campaignId}`);
            if (character.participantId)
                sheetAudience = sheetAudience.to(`participant:${character.participantId}`);
            sheetAudience.emit('character:sheet', { characterId, campaignId: character.campaignId });
            if (hitPointsChanged) {
                let audience = io.to(`admin:campaign:${character.campaignId}`);
                if (character.participantId)
                    audience = audience.to(`participant:${character.participantId}`);
                audience.emit('character:hitpoints', { characterId, hitPoints: sheet.hitPoints });
            }
            const scenes = db.prepare('SELECT DISTINCT scene_id id FROM scene_tokens WHERE character_id=?').all(characterId);
            for (const scene of scenes)
                io.to(`admin:campaign:${character.campaignId}`).emit('combat:state', readCombat(db, scene.id));
            emitPlayerScenes(character.campaignId);
        },
        previewTokensChanged(sceneId) {
            if (closed)
                return;
            const previous = previewTimers.get(sceneId);
            if (previous)
                clearTimeout(previous);
            sceneTokensChanged(sceneId);
            const timer = setTimeout(() => { previewTimers.delete(sceneId); sceneTokensChanged(sceneId); }, 900);
            timer.unref();
            previewTimers.set(sceneId, timer);
        },
        combatChanged(sceneId) {
            if (closed)
                return;
            const scene = db.prepare('SELECT campaign_id campaignId,status FROM scenes WHERE id=?').get(sceneId);
            if (!scene)
                return;
            io.to(`admin:campaign:${scene.campaignId}`).emit('combat:state', readCombat(db, sceneId));
            if (scene.status === 'active')
                emitPlayerScenes(scene.campaignId);
        },
        diceRolled(roll) {
            if (closed)
                return;
            let audience = io.to(`admin:campaign:${roll.campaignId}`);
            if (roll.visibility === 'public')
                audience = audience.to(`campaign:${roll.campaignId}`);
            else if (roll.visibility === 'private' && (roll.recipientId ?? roll.authorId))
                audience = audience.to(`participant:${roll.recipientId ?? roll.authorId}`);
            audience.emit('dice:roll', roll);
        },
        accessChanged,
        campaignsChanged,
        sceneChanged,
        sceneTokensChanged,
        disconnectCampaign(campaignId) {
            const participantIds = [...(presence.get(campaignId)?.keys() ?? [])];
            presence.delete(campaignId);
            for (const participantId of participantIds)
                io.in(`participant:${participantId}`).disconnectSockets(true);
            emitPresence(campaignId);
        },
        disconnectParticipant(participantId) {
            for (const [campaignId, users] of presence) {
                if (users.delete(participantId))
                    presenceChanged(campaignId);
            }
            io.in(`participant:${participantId}`).disconnectSockets(true);
        },
        onlineParticipantIds,
        close() { closed = true; for (const timer of previewTimers.values())
            clearTimeout(timer); previewTimers.clear(); io.close(); }
    };
}
