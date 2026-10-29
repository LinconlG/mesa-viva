import { randomInt, randomUUID } from 'node:crypto';
import { getScene, getPlayerActiveScene, listSceneTokens } from './scenes.js';
import { getCharacterSheet, recoverSession } from './campaigns.js';
import { parseCookies, validAdminToken } from './session.js';
import { changeVitals, markEffectReminders, readVitals } from './vitals.js';
export function initialMovement(db, characterId) {
    return { mode: 'walking', budget: characterId ? getCharacterSheet(db, characterId).sheet.speed.walking : 9, spent: 0, extra: 0, multiplier: 1, lastResetRound: 0 };
}
export function saveCombat(db, state) {
    const saved = { ...state, entries: state.entries.map(({ vitals, ...entry }) => entry) };
    db.prepare('INSERT INTO scene_combat(scene_id,state_json) VALUES (?,?) ON CONFLICT(scene_id) DO UPDATE SET state_json=excluded.state_json').run(state.sceneId, JSON.stringify(saved));
}
function resetMovement(db, state, tokenId) {
    const entry = state.entries.find(item => item.tokenId === tokenId);
    const token = listSceneTokens(db, state.sceneId).find(item => item.id === tokenId);
    const movement = entry.movement;
    const speed = token.characterId ? getCharacterSheet(db, token.characterId).sheet.speed[movement.mode] : 9;
    movement.budget = Math.max(0, speed + movement.extra);
    movement.spent = 0;
    movement.lastResetRound = state.round;
}
export function readCombat(db, sceneId) {
    const row = db.prepare('SELECT state_json state FROM scene_combat WHERE scene_id=?').get(sceneId);
    const state = row ? JSON.parse(row.state) : { sceneId, revision: 0, enabled: false, paused: false, round: 1, currentTokenId: null, entries: [] };
    const tokens = listSceneTokens(db, sceneId);
    const currentIndex = state.entries.findIndex(entry => entry.tokenId === state.currentTokenId);
    state.entries = state.entries.filter(entry => tokens.some(token => token.id === entry.tokenId)).map(entry => ({ ...entry, name: tokens.find(token => token.id === entry.tokenId).name }));
    for (const entry of state.entries)
        entry.movement ??= initialMovement(db, tokens.find(token => token.id === entry.tokenId).characterId);
    for (const entry of state.entries)
        entry.vitals = readVitals(db, tokens.find(token => token.id === entry.tokenId));
    if (!state.entries.some(entry => entry.tokenId === state.currentTokenId))
        state.currentTokenId = state.enabled ? state.entries[Math.max(0, currentIndex) % (state.entries.length || 1)]?.tokenId ?? null : null;
    if (!state.entries.length) {
        state.enabled = false;
        state.paused = false;
        state.currentTokenId = null;
    }
    return state;
}
export function playerCombat(db, scene, participantId) {
    const state = readCombat(db, scene.id);
    const visible = new Set(scene.tokens.map(token => token.id));
    state.entries = state.entries.filter(entry => visible.has(entry.tokenId)).map(({ tokenId, name, initiative, movement, vitals }) => ({ tokenId, name, initiative, ...(scene.tokens.find(token => token.id === tokenId)?.controllerId === participantId ? { ...(movement ? { movement } : {}), ...(vitals ? { vitals } : {}) } : {}) }));
    if (!state.entries.some(entry => entry.tokenId === state.currentTokenId))
        state.currentTokenId = null;
    return state;
}
function applyAction(db, state, action) {
    const tokens = listSceneTokens(db, state.sceneId);
    const entry = 'tokenId' in action ? state.entries.find(item => item.tokenId === action.tokenId) : undefined;
    if ('tokenId' in action && !entry)
        throw new Error('combat_entry_not_found');
    switch (action.type) {
        case 'vitals':
            changeVitals(db, tokens.find(token => token.id === action.tokenId), state, action.version, action.change);
            break;
        case 'undo-move': {
            const move = db.prepare('SELECT command_id commandId,cost,turn_key turnKey,from_x fromX,from_y fromY,to_x toX,to_y toY FROM token_move_commands WHERE scene_id=? AND token_id=? AND undone=0 ORDER BY rowid DESC LIMIT 1').get(state.sceneId, action.tokenId);
            const token = tokens.find(item => item.id === action.tokenId);
            const movement = entry.movement;
            if (token.locked || getScene(db, state.sceneId).layers.tokens.locked)
                throw new Error('invalid_combat_command');
            if (!move || move.turnKey !== `${state.encounterId ?? 'legacy'}:${movement.lastResetRound}` || Math.hypot(token.x - move.toX, token.y - move.toY) > 0.000001)
                throw new Error('invalid_combat_command');
            db.prepare('UPDATE scene_tokens SET x=?,y=?,updated_at=? WHERE id=?').run(move.fromX, move.fromY, new Date().toISOString(), token.id);
            movement.spent = Math.max(0, movement.spent - move.cost);
            db.prepare('UPDATE token_move_commands SET undone=1 WHERE command_id=?').run(move.commandId);
            break;
        }
        case 'movement-pause':
            if (typeof action.paused !== 'boolean')
                throw new Error('invalid_combat_command');
            state.movementPaused = action.paused;
            break;
        case 'movement':
            if (![action.budget, action.spent, action.extra, action.multiplier].every(Number.isFinite) || action.budget < 0 || action.budget > 10000 || action.spent < 0 || action.spent > 10000 || Math.abs(action.extra) > 1000 || action.multiplier < 1 || action.multiplier > 10)
                throw new Error('invalid_combat_command');
            Object.assign(entry.movement, { budget: action.budget, spent: action.spent, extra: action.extra, multiplier: action.multiplier });
            break;
        case 'mode':
            if (!['walking', 'flying', 'swimming', 'climbing', 'burrowing'].includes(action.mode))
                throw new Error('invalid_combat_command');
            entry.movement.mode = action.mode;
            break;
        case 'add': {
            if (!Array.isArray(action.tokenIds) || !action.tokenIds.length || action.tokenIds.length > 100 || action.tokenIds.some(id => typeof id !== 'string' || !tokens.some(token => token.id === id)))
                throw new Error('invalid_combat_command');
            for (const id of action.tokenIds)
                if (!state.entries.some(item => item.tokenId === id)) {
                    const token = tokens.find(item => item.id === id);
                    state.entries.push({ tokenId: id, name: token.name, initiative: 0, movement: initialMovement(db, token.characterId) });
                }
            if (state.entries.length > 100)
                throw new Error('invalid_combat_command');
            break;
        }
        case 'remove': {
            const index = state.entries.indexOf(entry);
            state.entries.splice(index, 1);
            if (state.currentTokenId === action.tokenId)
                state.currentTokenId = state.entries[index % (state.entries.length || 1)]?.tokenId ?? null;
            if (!state.entries.length) {
                state.enabled = false;
                state.paused = false;
            }
            break;
        }
        case 'initiative':
            if (!Number.isFinite(action.value) || Math.abs(action.value) > 1000)
                throw new Error('invalid_combat_command');
            entry.initiative = action.value;
            delete entry.lastRoll;
            break;
        case 'roll': {
            const token = tokens.find(item => item.id === action.tokenId);
            const bonus = token.characterId ? getCharacterSheet(db, token.characterId).sheet.initiative : 0;
            const die = randomInt(1, 21);
            entry.initiative = die + bonus;
            entry.lastRoll = `d20 [${die}] ${bonus < 0 ? '−' : '+'} ${Math.abs(bonus)} = ${entry.initiative}`;
            break;
        }
        case 'sort':
            state.entries.sort((a, b) => b.initiative - a.initiative);
            break;
        case 'reorder': {
            if (action.direction !== -1 && action.direction !== 1)
                throw new Error('invalid_combat_command');
            const index = state.entries.indexOf(entry);
            const target = index + action.direction;
            if (target >= 0 && target < state.entries.length)
                [state.entries[index], state.entries[target]] = [state.entries[target], state.entries[index]];
            break;
        }
        case 'start':
            if (!state.entries.length || state.enabled)
                throw new Error('invalid_combat_command');
            state.enabled = true;
            state.paused = false;
            state.round = 1;
            state.currentTokenId = state.entries[0].tokenId;
            state.encounterId = randomUUID();
            for (const item of state.entries) {
                resetMovement(db, state, item.tokenId);
                item.movement.lastResetRound = 0;
            }
            state.entries[0].movement.lastResetRound = 1;
            markEffectReminders(db, state, tokens, 'start', state.currentTokenId);
            break;
        case 'end':
            state.enabled = false;
            state.paused = false;
            state.currentTokenId = null;
            break;
        case 'pause':
            if (!state.enabled)
                throw new Error('invalid_combat_command');
            state.paused = true;
            break;
        case 'resume':
            if (!state.enabled)
                throw new Error('invalid_combat_command');
            state.paused = false;
            break;
        case 'select':
            if (!state.enabled)
                throw new Error('invalid_combat_command');
            state.currentTokenId = action.tokenId;
            break;
        case 'round':
            if (!Number.isInteger(action.value) || action.value < 1 || action.value > 1000000)
                throw new Error('invalid_combat_command');
            state.round = action.value;
            markEffectReminders(db, state, tokens, 'round', state.currentTokenId);
            break;
        case 'next':
        case 'previous': {
            if (!state.enabled || state.paused || !state.entries.length)
                throw new Error('invalid_combat_command');
            if (action.type === 'next')
                markEffectReminders(db, state, tokens, 'end', state.currentTokenId);
            let index = state.entries.findIndex(item => item.tokenId === state.currentTokenId);
            if (action.type === 'next') {
                index++;
                if (index >= state.entries.length) {
                    index = 0;
                    state.round++;
                }
            }
            else {
                if (index === 0 && state.round === 1)
                    throw new Error('invalid_combat_command');
                index--;
                if (index < 0) {
                    index = state.entries.length - 1;
                    state.round--;
                }
            }
            state.currentTokenId = state.entries[index].tokenId;
            if (action.type === 'next' && state.entries[index].movement.lastResetRound < state.round)
                resetMovement(db, state, state.currentTokenId);
            if (action.type === 'next')
                markEffectReminders(db, state, tokens, 'start', state.currentTokenId);
            break;
        }
        default: throw new Error('invalid_combat_command');
    }
}
export function registerCombatRoutes(app, db, secret, hub) {
    const statuses = { admin_required: 403, session_required: 403, scene_not_found: 404, combat_entry_not_found: 404, invalid_combat_command: 400, combat_conflict: 409, vitals_conflict: 409, combat_inactive_scene: 409 };
    app.get('/api/scenes/:id/combat', async (request, reply) => {
        try {
            const id = request.params.id;
            const cookies = parseCookies(request.headers.cookie);
            if (validAdminToken(secret, cookies.mesa_admin)) {
                getScene(db, id);
                return { combat: readCombat(db, id) };
            }
            const session = recoverSession(db, cookies.mesa_session ?? '');
            if (!session)
                throw new Error('session_required');
            const scene = getPlayerActiveScene(db, session.campaignId, session.participantId);
            if (!scene || scene.id !== id)
                throw new Error('scene_not_found');
            return { combat: playerCombat(db, scene, session.participantId) };
        }
        catch (error) {
            const code = error instanceof Error ? error.message : 'unknown_error';
            return reply.code(statuses[code] ?? 500).send({ error: code });
        }
    });
    app.post('/api/scenes/:id/combat', async (request, reply) => {
        let transaction = false;
        try {
            const cookies = parseCookies(request.headers.cookie);
            const admin = validAdminToken(secret, cookies.mesa_admin);
            const session = admin ? null : recoverSession(db, cookies.mesa_session ?? '');
            if (!admin && !session)
                throw new Error('session_required');
            const id = request.params.id;
            const scene = getScene(db, id);
            if (scene.status !== 'active' || !db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(scene.campaignId))
                throw new Error('combat_inactive_scene');
            const body = request.body;
            if (!body || typeof body.commandId !== 'string' || !/^[\w-]{16,80}$/.test(body.commandId) || !Number.isInteger(body.revision) || !body.action || typeof body.action !== 'object')
                throw new Error('invalid_combat_command');
            if (!admin && (session.campaignId !== scene.campaignId || body.action.type !== 'mode' || !scene.tokens.some(token => token.id === body.action.tokenId && token.controllerId === session.participantId && !token.hidden)))
                throw new Error('admin_required');
            const payload = JSON.stringify({ actorId: session?.participantId ?? 'admin', ...body });
            const authorizedState = () => admin ? readCombat(db, id) : playerCombat(db, getPlayerActiveScene(db, session.campaignId, session.participantId), session.participantId);
            db.exec('BEGIN IMMEDIATE');
            transaction = true;
            const previous = db.prepare('SELECT request_json request FROM combat_commands WHERE scene_id=? AND command_id=?').get(id, body.commandId);
            if (previous) {
                if (previous.request !== payload)
                    throw new Error('combat_conflict');
                db.exec('COMMIT');
                transaction = false;
                return { combat: authorizedState() };
            }
            const combat = readCombat(db, id);
            if (combat.revision !== body.revision)
                throw new Error('combat_conflict');
            applyAction(db, combat, body.action);
            combat.revision++;
            saveCombat(db, combat);
            db.prepare('INSERT INTO combat_commands(scene_id,command_id,request_json,created_at) VALUES (?,?,?,?)').run(id, body.commandId, payload, new Date().toISOString());
            db.exec('COMMIT');
            transaction = false;
            hub.combatChanged(id);
            if (body.action.type === 'vitals') {
                const token = scene.tokens.find(token => token.id === body.action.tokenId);
                if (token.characterId)
                    hub.characterChanged(token.characterId, ['manual', 'set-hp', 'damage', 'heal', 'undo'].includes(body.action.change.operation));
            }
            if (body.action.type === 'undo-move')
                hub.sceneTokensChanged(id);
            return { combat: authorizedState() };
        }
        catch (error) {
            if (transaction)
                db.exec('ROLLBACK');
            const code = error instanceof Error ? error.message : 'unknown_error';
            return reply.code(statuses[code] ?? 500).send({ error: code });
        }
    });
}
