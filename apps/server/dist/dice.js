import { randomInt, randomUUID } from 'node:crypto';
import { recoverSession, getCharacterSheet } from './campaigns.js';
import { sheetEffectSource, sheetRollFormula } from '@mesa-viva/domain';
import { parseSheetRollSource } from './sheetCombat.js';
import { parseCookies, validAdminToken } from './session.js';
function calculate(expression, mode, allowConstant = false) {
    const parts = expression.match(/[+-]?\d*d\d+|[+-]?\d+/g);
    if (!parts || parts.join('') !== expression || parts.length > 20)
        throw new Error('invalid_dice_expression');
    let count = 0;
    let d20 = 0;
    const terms = parts.map(part => {
        const sign = part.startsWith('-') ? -1 : 1;
        const value = part.replace(/^[+-]/, '');
        if (!value.includes('d')) {
            const constant = Number(value);
            if (constant > 10000)
                throw new Error('invalid_dice_expression');
            return { sign, constant, quantity: 0, sides: 0 };
        }
        const [amount, faces] = value.split('d');
        const quantity = amount ? Number(amount) : 1;
        const sides = Number(faces);
        count += quantity;
        if (quantity < 1 || count > 100 || ![4, 6, 8, 10, 12, 20, 100].includes(sides))
            throw new Error('invalid_dice_expression');
        if (sides === 20)
            d20 += quantity;
        return { sign, constant: 0, quantity, sides };
    });
    if ((!count && !allowConstant) || (mode !== 'normal' && (d20 !== 1 || terms.some(term => term.sides === 20 && term.sign < 0))))
        throw new Error('invalid_dice_expression');
    let total = 0;
    let natural = null;
    const details = terms.map(term => {
        let value = term.constant;
        let text = String(value);
        if (term.quantity) {
            const results = Array.from({ length: term.quantity }, () => randomInt(1, term.sides + 1));
            if (mode !== 'normal' && term.sides === 20) {
                results.push(randomInt(1, 21));
                value = mode === 'advantage' ? Math.max(...results) : Math.min(...results);
                text = `d20 [${results.join(', ')} → ${value}]`;
            }
            else {
                value = results.reduce((sum, result) => sum + result, 0);
                text = `${term.quantity}d${term.sides} [${results.join(', ')}]`;
            }
            if (natural === null && term.sides === 20 && term.quantity === 1 && term.sign > 0)
                natural = value;
        }
        total += term.sign * value;
        return `${term.sign < 0 ? '−' : '+'} ${text}`;
    });
    return { total, breakdown: details.join(' ').replace(/^\+ /, ''), natural };
}
export function registerDiceRoutes(app, db, secret, hub) {
    function authorize(request) {
        const campaignId = request.params.id;
        const campaign = db.prepare('SELECT archived_at archivedAt,room_open roomOpen FROM campaigns WHERE id=?').get(campaignId);
        if (!campaign || campaign.archivedAt)
            throw new Error('campaign_not_found');
        const cookies = parseCookies(request.headers.cookie);
        const admin = validAdminToken(secret, cookies.mesa_admin);
        const session = admin ? null : recoverSession(db, cookies.mesa_session ?? '');
        if (!admin && (!session || session.campaignId !== campaignId))
            throw new Error('session_required');
        return { campaignId, admin, authorId: session?.participantId ?? null, authorName: session?.displayName ?? 'Mestre', roomOpen: Boolean(campaign.roomOpen) };
    }
    const status = { campaign_not_found: 404, character_not_found: 404, session_required: 403, character_access_denied: 403, sheet_roll_unavailable: 409, room_closed: 409, dice_rate_limit: 429, dice_command_conflict: 409, invalid_dice_expression: 400, invalid_dice_request: 400 };
    app.get('/api/campaigns/:id/dice', async (request, reply) => {
        try {
            const actor = authorize(request);
            const rows = db.prepare(`SELECT roll_json roll FROM dice_rolls WHERE campaign_id=? AND (?=1 OR visibility='public' OR (visibility='private' AND recipient_id=?)) ORDER BY rowid DESC LIMIT 100`).all(actor.campaignId, actor.admin ? 1 : 0, actor.authorId);
            return { rolls: rows.map(row => JSON.parse(row.roll)) };
        }
        catch (error) {
            const code = error instanceof Error ? error.message : 'unknown_error';
            return reply.code(status[code] ?? 500).send({ error: code });
        }
    });
    app.post('/api/campaigns/:id/dice', async (request, reply) => {
        try {
            const actor = authorize(request);
            const body = request.body;
            if (!body || typeof body.commandId !== 'string' || !/^[\w-]{16,80}$/.test(body.commandId) || (body.source == null && (typeof body.expression !== 'string' || body.expression.length > 150)) || !['public', 'gm', 'private'].includes(String(body.visibility)) || !['normal', 'advantage', 'disadvantage'].includes(String(body.mode)))
                throw new Error('invalid_dice_request');
            const source = body.source == null ? null : parseSheetRollSource(body.source);
            let expression = source ? '' : String(body.expression).toLowerCase().replace(/\s/g, '');
            const visibility = body.visibility;
            const mode = body.mode;
            const recipientId = visibility === 'private' ? (actor.admin ? body.recipientId : actor.authorId) : null;
            if (visibility === 'private' && (typeof recipientId !== 'string' || !recipientId || recipientId.length > 80))
                throw new Error('invalid_dice_request');
            if (!actor.admin && body.recipientId != null && body.recipientId !== actor.authorId)
                throw new Error('invalid_dice_request');
            const key = actor.authorId ?? 'admin';
            const payload = JSON.stringify({ ...(source ? { source } : { expression }), visibility, mode, ...(actor.admin && visibility === 'private' ? { recipientId } : {}) });
            const previous = db.prepare('SELECT roll_json roll,request_json request FROM dice_rolls WHERE campaign_id=? AND actor_key=? AND command_id=?').get(actor.campaignId, key, body.commandId);
            if (previous) {
                if (previous.request !== payload)
                    throw new Error('dice_command_conflict');
                const roll = JSON.parse(previous.roll);
                return { roll: actor.admin || visibility !== 'gm' ? roll : null };
            }
            if (!actor.admin && !actor.roomOpen)
                throw new Error('room_closed');
            let slotSheet = null;
            let attackCount = 1;
            let effectText;
            let label = '';
            let combined = null;
            if (source) {
                const { character, sheet } = getCharacterSheet(db, source.characterId);
                if (character.campaignId !== actor.campaignId || (!actor.admin && character.participantId !== actor.authorId))
                    throw new Error('character_access_denied');
                if (source.phase === 'effect' && mode !== 'normal')
                    throw new Error('invalid_dice_request');
                const resolved = sheetRollFormula(sheet, source);
                attackCount = source.phase !== 'effect' ? resolved.attacks ?? 1 : 1;
                const selectedSpell = source.type === 'spell' ? sheet.spellcasting.spells.find(item => item.id === source.itemId) : undefined;
                if (selectedSpell && source.phase === 'effect' && (selectedSpell.roll?.kind === 'effect' || (selectedSpell.roll?.kind === 'save' && !selectedSpell.roll.damage.length)))
                    effectText = selectedSpell.description;
                if (source.spendSlot) {
                    const spell = source.type === 'spell' ? sheet.spellcasting.spells.find(item => item.id === source.itemId) : undefined;
                    if (!spell || spell.level === 0 || (spell.roll?.kind === 'attack' && source.phase === 'effect'))
                        throw new Error('invalid_dice_request');
                    const slot = sheet.spellcasting.slots.find(item => item.level === (source.castLevel ?? spell.level));
                    if (!slot || slot.expended >= slot.maximum)
                        throw new Error('sheet_roll_unavailable');
                    slotSheet = { ...sheet, spellcasting: { ...sheet.spellcasting, slots: sheet.spellcasting.slots.map(item => item.level === slot.level ? { ...item, expended: item.expended + 1 } : item) } };
                }
                if (source.phase === 'combined')
                    combined = { sheet, source, criticalFrom: resolved.criticalFrom ?? 20, attacks: resolved.attacks ?? 1 };
                expression = resolved.expression;
                label = `${character.name}: ${resolved.label}`.slice(0, 240);
                if (expression.length > 150)
                    throw new Error('invalid_dice_expression');
            }
            const recipient = recipientId ? db.prepare('SELECT display_name name FROM participants WHERE id=? AND campaign_id=? AND access_revoked_at IS NULL').get(recipientId, actor.campaignId) : undefined;
            if (recipientId && !recipient)
                throw new Error('invalid_dice_request');
            const recent = db.prepare('SELECT COUNT(*) count FROM dice_rolls WHERE campaign_id=? AND actor_key=? AND created_at>?').get(actor.campaignId, key, new Date(Date.now() - 10000).toISOString());
            if (recent.count >= 10)
                throw new Error('dice_rate_limit');
            const result = calculate(expression, mode, Boolean(source));
            if (source?.phase === 'effect' && result.total < 0) {
                result.total = 0;
                result.breakdown += ' → mínimo 0';
            }
            const roll = { id: randomUUID(), campaignId: actor.campaignId, authorId: actor.authorId, authorName: actor.authorName, recipientId: recipientId, recipientName: recipient?.name ?? null, expression, visibility, mode, total: result.total, breakdown: result.breakdown, ...(label ? { label } : {}), createdAt: new Date().toISOString() };
            if (effectText !== undefined)
                roll.effectText = effectText;
            if (!combined && attackCount > 1)
                roll.additionalAttacks = Array.from({ length: attackCount - 1 }, () => { const hit = calculate(expression, mode, true); return { expression, total: hit.total, breakdown: hit.breakdown }; });
            if (combined) {
                if (result.natural === null)
                    throw new Error('invalid_dice_request');
                const critical = result.natural >= combined.criticalFrom;
                const damage = sheetRollFormula(combined.sheet, sheetEffectSource(combined.source, critical));
                if (damage.expression.length > 150)
                    throw new Error('invalid_dice_expression');
                const effect = calculate(damage.expression, 'normal', true);
                roll.attackResult = { natural: result.natural, critical, automaticMiss: result.natural === 1 };
                roll.damageResult = { expression: damage.expression, total: Math.max(0, effect.total), breakdown: effect.breakdown + (effect.total < 0 ? ' → mínimo 0' : ''), label: damage.label };
            }
            if (combined && combined.attacks > 1) {
                roll.additionalAttacks = [];
                for (let index = 1; index < combined.attacks; index++) {
                    const hit = calculate(expression, mode, true);
                    if (hit.natural === null)
                        throw new Error('invalid_dice_request');
                    const critical = hit.natural >= combined.criticalFrom;
                    const damage = sheetRollFormula(combined.sheet, sheetEffectSource(combined.source, critical));
                    const effect = calculate(damage.expression, 'normal', true);
                    roll.additionalAttacks.push({ expression, total: hit.total, breakdown: hit.breakdown, attackResult: { natural: hit.natural, critical, automaticMiss: hit.natural === 1 }, damageResult: { expression: damage.expression, total: Math.max(0, effect.total), breakdown: effect.breakdown, label: damage.label } });
                }
            }
            db.exec('BEGIN IMMEDIATE');
            try {
                if (slotSheet && source)
                    db.prepare('UPDATE characters SET sheet_json=?,updated_at=? WHERE id=?').run(JSON.stringify(slotSheet), roll.createdAt, source.characterId);
                db.prepare('INSERT INTO dice_rolls(id,campaign_id,actor_key,command_id,request_json,author_id,recipient_id,visibility,roll_json,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(roll.id, actor.campaignId, key, body.commandId, payload, actor.authorId, roll.recipientId ?? null, visibility, JSON.stringify(roll), roll.createdAt);
                db.exec('COMMIT');
            }
            catch (error) {
                db.exec('ROLLBACK');
                throw error;
            }
            if (slotSheet && source)
                hub.characterChanged(source.characterId);
            hub.diceRolled(roll);
            return { roll: actor.admin || visibility !== 'gm' ? roll : null };
        }
        catch (error) {
            const code = error instanceof Error ? error.message : 'unknown_error';
            return reply.code(status[code] ?? 500).send({ error: code });
        }
    });
}
