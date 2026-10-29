import { movementMeters } from '@mesa-viva/domain';
import { getScene, listSceneTokens, validatePlayerTokenPath } from './scenes.js';
import { readCombat, saveCombat } from './combat.js';
export function movePlayerToken(db, hub, tokenId, participantId, request, asMaster = false) {
    const row = db.prepare('SELECT scene_id sceneId,controller_id controllerId FROM scene_tokens WHERE id=?').get(tokenId);
    if (!row)
        throw new Error('token_not_found');
    if (!asMaster && row.controllerId !== participantId)
        throw new Error('token_control_denied');
    const scene = getScene(db, row.sceneId);
    if (scene.status !== 'active' || (!asMaster && (!scene.layers.tokens.visible || scene.tokens.find(token => token.id === tokenId).hidden)))
        throw new Error('movement_unavailable');
    const pointValid = (point) => point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
    if (!request || typeof request.commandId !== 'string' || !/^[\w-]{16,80}$/.test(request.commandId) || !['preview', 'commit', 'cancel'].includes(request.phase))
        throw new Error('invalid_movement_command');
    if (request.phase === 'cancel') {
        hub.sceneTokensChanged(row.sceneId);
        return { token: listSceneTokens(db, row.sceneId).find(token => token.id === tokenId), distance: 0, cost: 0, remaining: null };
    }
    if (!pointValid(request.origin) || !Array.isArray(request.path) || !request.path.length || request.path.length > 256 || request.path.some(point => !pointValid(point)))
        throw new Error('invalid_movement_command');
    const payload = JSON.stringify({ tokenId, origin: request.origin, path: request.path });
    let transaction = false;
    try {
        db.exec('BEGIN IMMEDIATE');
        transaction = true;
        const prior = db.prepare('SELECT request_json request,participant_id participantId,distance,cost FROM token_move_commands WHERE command_id=?').get(request.commandId);
        if (prior) {
            if (prior.participantId !== participantId || prior.request !== payload)
                throw new Error('movement_conflict');
            db.exec('COMMIT');
            transaction = false;
            hub.sceneTokensChanged(row.sceneId);
            return { token: listSceneTokens(db, row.sceneId).find(token => token.id === tokenId), distance: prior.distance, cost: prior.cost, remaining: null };
        }
        const origin = scene.tokens.find(token => token.id === tokenId);
        if (Math.hypot(origin.x - request.origin.x, origin.y - request.origin.y) > 0.000001)
            throw new Error('movement_conflict');
        const combat = readCombat(db, row.sceneId);
        if (combat.movementPaused || (combat.enabled && combat.paused))
            throw new Error('movement_paused');
        const entry = combat.entries.find(item => item.tokenId === tokenId);
        if (combat.enabled && (!entry || combat.currentTokenId !== tokenId))
            throw new Error('movement_out_of_turn');
        const validated = validatePlayerTokenPath(db, tokenId, participantId, request.path, asMaster);
        let previous = { x: origin.x, y: origin.y };
        let distance = 0;
        for (const point of validated.positions) {
            distance += movementMeters(previous, point, scene);
            previous = point;
        }
        distance = Math.round(distance * 1000000) / 1000000;
        const movement = combat.enabled ? entry.movement : null;
        const cost = distance * (movement?.multiplier ?? 1);
        if (movement && cost > Math.max(0, movement.budget - movement.spent) + 0.000001)
            throw new Error('movement_budget_exceeded');
        const remaining = movement ? Math.max(0, movement.budget - movement.spent - cost) : null;
        db.prepare('UPDATE scene_tokens SET x=?,y=?,updated_at=? WHERE id=?').run(validated.position.x, validated.position.y, new Date().toISOString(), tokenId);
        const token = listSceneTokens(db, row.sceneId).find(item => item.id === tokenId);
        if (request.phase === 'preview') {
            // Broadcast validated temporary geometry, then roll back position and exploration.
            // A timeout restores the confirmed snapshot if dragging stops or the client drops.
            hub.previewTokensChanged(row.sceneId);
            db.exec('ROLLBACK');
            transaction = false;
            return { token, distance, cost, remaining };
        }
        if (movement) {
            movement.spent += cost;
            combat.revision++;
            saveCombat(db, combat);
        }
        db.prepare('INSERT INTO token_move_commands(command_id,participant_id,token_id,scene_id,request_json,distance,cost,turn_key,from_x,from_y,to_x,to_y,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(request.commandId, participantId, tokenId, row.sceneId, payload, distance, cost, movement ? `${combat.encounterId ?? 'legacy'}:${movement.lastResetRound}` : 'free', origin.x, origin.y, token.x, token.y, new Date().toISOString());
        db.exec('COMMIT');
        transaction = false;
        hub.sceneTokensChanged(row.sceneId);
        return { token, distance, cost, remaining };
    }
    catch (error) {
        if (transaction)
            db.exec('ROLLBACK');
        hub.sceneTokensChanged(row.sceneId);
        throw error;
    }
}
