import { randomUUID } from 'node:crypto';
import { getCharacterSheet, updateCharacterSheet } from './campaigns.js';
const entityKey = (token) => token.characterId ? `character:${token.characterId}` : `token:${token.id}`;
export function readVitals(db, token) {
    const row = db.prepare('SELECT revision,status_json status FROM combat_vitals WHERE entity_key=?').get(entityKey(token));
    const status = row ? JSON.parse(row.status) : { version: '', hitPoints: { current: 1, maximum: 1, temporary: 0 }, conditions: [], concentration: '', concentrationCheck: false, notes: '', effects: [], lastChange: '' };
    if (token.characterId)
        status.hitPoints = getCharacterSheet(db, token.characterId).sheet.hitPoints;
    status.version = JSON.stringify([row?.revision ?? 0, status.hitPoints]);
    return status;
}
function writeVitals(db, token, status, sceneId, writeHp) {
    const campaign = db.prepare('SELECT campaign_id campaignId FROM scenes WHERE id=?').get(sceneId);
    if (writeHp && token.characterId) {
        const { sheet } = getCharacterSheet(db, token.characterId);
        updateCharacterSheet(db, token.characterId, { ...sheet, hitPoints: status.hitPoints });
    }
    db.prepare('INSERT INTO combat_vitals(entity_key,campaign_id,character_id,token_id,revision,status_json) VALUES (?,?,?,?,1,?) ON CONFLICT(entity_key) DO UPDATE SET revision=revision+1,status_json=excluded.status_json').run(entityKey(token), campaign.campaignId, token.characterId ?? null, token.characterId ? null : token.id, JSON.stringify(status));
}
const validText = (value, max) => typeof value === 'string' && value.length <= max;
export function changeVitals(db, token, state, version, change) {
    const before = readVitals(db, token);
    if (version !== before.version)
        throw new Error('vitals_conflict');
    if (!change || typeof change !== 'object')
        throw new Error('invalid_combat_command');
    const next = structuredClone(before);
    let writeHp = false;
    switch (change.operation) {
        case 'manual': {
            const hp = change.hitPoints;
            if (!hp || ![hp.current, hp.maximum, hp.temporary].every(value => Number.isInteger(value) && value >= 0 && value <= 99999) || hp.maximum < 1 || hp.current > hp.maximum || !Array.isArray(change.conditions) || change.conditions.length > 20 || change.conditions.some(item => !validText(item, 60) || !item.trim()) || !validText(change.concentration, 120) || !validText(change.notes, 4000))
                throw new Error('invalid_combat_command');
            next.hitPoints = { ...hp };
            next.conditions = [...new Set(change.conditions.map(item => item.trim()))];
            if (change.concentration.trim() !== next.concentration)
                next.concentrationCheck = false;
            next.concentration = change.concentration.trim();
            next.notes = change.notes;
            next.lastChange = 'PV e estado corrigidos manualmente';
            writeHp = true;
            break;
        }
        case 'set-hp': {
            const hp = change.hitPoints;
            if (!hp || ![hp.current, hp.maximum, hp.temporary].every(value => Number.isInteger(value) && value >= 0 && value <= 99999) || hp.maximum < 1 || hp.current > hp.maximum)
                throw new Error('invalid_combat_command');
            next.hitPoints = { ...hp };
            next.lastChange = 'PV corrigidos manualmente';
            writeHp = true;
            break;
        }
        case 'damage':
        case 'heal': {
            if (!Number.isInteger(change.amount) || change.amount < 1 || change.amount > 99999)
                throw new Error('invalid_combat_command');
            const hp = next.hitPoints;
            if (change.operation === 'damage') {
                const absorbed = Math.min(hp.temporary, change.amount);
                hp.temporary -= absorbed;
                hp.current = Math.max(0, hp.current - change.amount + absorbed);
                if (next.concentration)
                    next.concentrationCheck = true;
                next.lastChange = `Dano ${change.amount}; ${absorbed} absorvido por PV temporários`;
            }
            else {
                hp.current = Math.min(hp.maximum, Math.max(0, hp.current) + change.amount);
                next.lastChange = `Cura ${change.amount}`;
            }
            writeHp = true;
            break;
        }
        case 'status':
            if (!Array.isArray(change.conditions) || change.conditions.length > 20 || change.conditions.some(item => !validText(item, 60) || !item.trim()) || !validText(change.concentration, 120) || !validText(change.notes, 4000))
                throw new Error('invalid_combat_command');
            next.conditions = [...new Set(change.conditions.map(item => item.trim()))];
            if (change.concentration.trim() !== next.concentration)
                next.concentrationCheck = false;
            next.concentration = change.concentration.trim();
            next.notes = change.notes;
            next.lastChange = 'Condições, concentração e observações atualizadas';
            break;
        case 'effect-add': {
            if (next.effects.length >= 30 || !validText(change.name, 80) || !change.name.trim() || !validText(change.source, 160) || !validText(change.duration, 120) || !['manual', 'round', 'start', 'end'].includes(change.boundary) || (change.expiresRound !== null && (!Number.isInteger(change.expiresRound) || change.expiresRound < 1 || change.expiresRound > 1000000)) || (change.boundary !== 'manual' && change.expiresRound === null))
                throw new Error('invalid_combat_command');
            next.effects.push({ id: randomUUID(), name: change.name.trim(), source: change.source.trim(), duration: change.duration.trim(), expiresRound: change.expiresRound, boundary: change.boundary, due: state.enabled && change.boundary !== 'manual' && change.expiresRound !== null && (change.expiresRound < state.round || (change.boundary === 'round' && change.expiresRound === state.round)), sceneId: state.sceneId, encounterId: state.enabled ? state.encounterId ?? null : null });
            next.lastChange = `Efeito adicionado: ${change.name.trim()}`;
            break;
        }
        case 'effect-remove':
            if (!next.effects.some(effect => effect.id === change.effectId))
                throw new Error('invalid_combat_command');
            next.effects = next.effects.filter(effect => effect.id !== change.effectId);
            next.lastChange = 'Efeito removido manualmente';
            break;
        case 'concentration-checked':
            next.concentrationCheck = false;
            next.lastChange = 'Lembrete de concentração conferido';
            break;
        case 'undo': {
            const last = db.prepare('SELECT id,before_json before,after_json after FROM combat_vitals_history WHERE entity_key=? AND undone=0 ORDER BY rowid DESC LIMIT 1').get(entityKey(token));
            if (!last || JSON.parse(last.after).version !== before.version)
                throw new Error('vitals_conflict');
            const restored = JSON.parse(last.before);
            restored.lastChange = 'Último ajuste desfeito pelo mestre';
            writeVitals(db, token, restored, state.sceneId, true);
            db.prepare('UPDATE combat_vitals_history SET undone=1 WHERE id=?').run(last.id);
            return;
        }
        default: throw new Error('invalid_combat_command');
    }
    writeVitals(db, token, next, state.sceneId, writeHp);
    const after = readVitals(db, token);
    db.prepare('INSERT INTO combat_vitals_history(id,entity_key,scene_id,before_json,after_json,created_at) VALUES (?,?,?,?,?,?)').run(randomUUID(), entityKey(token), state.sceneId, JSON.stringify(before), JSON.stringify(after), new Date().toISOString());
}
export function markEffectReminders(db, state, tokens, boundary, activeTokenId) {
    if (!state.enabled)
        return;
    const seen = new Set();
    for (const entry of state.entries) {
        const token = tokens.find(item => item.id === entry.tokenId);
        if (seen.has(entityKey(token)))
            continue;
        seen.add(entityKey(token));
        const status = readVitals(db, token);
        let changed = false;
        for (const effect of status.effects) {
            if (effect.sceneId !== state.sceneId || (effect.encounterId && effect.encounterId !== state.encounterId))
                continue;
            if (!effect.encounterId && state.enabled) {
                effect.encounterId = state.encounterId ?? null;
                changed = true;
            }
            if (!effect.due && effect.expiresRound !== null && effect.expiresRound <= state.round && (effect.boundary === 'round' || (effect.boundary === boundary && entry.tokenId === activeTokenId))) {
                effect.due = true;
                changed = true;
            }
        }
        if (changed)
            writeVitals(db, token, status, state.sceneId, false);
    }
}
