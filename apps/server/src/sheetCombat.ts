import { randomUUID } from 'node:crypto';
import type { CharacterAttack, DamageDice, SheetRollSource, SpellRoll } from '@mesa-viva/protocol';
import { combatAbilities, damageDiceSides, damageTypes } from '@mesa-viva/domain';
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';
const integer = (value: unknown, fallback: number, min: number, max: number) => Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Math.trunc(Number(value)))) : fallback;
function ability(value: unknown): DamageDice['ability'] { return combatAbilities.some(([key]) => key === value) ? value as DamageDice['ability'] : ''; }
export function normalizeDamage(value: unknown): DamageDice[] {
  return (Array.isArray(value) ? value : []).slice(0, 8).map(item => {
    const row = record(item);
    return { count: integer(row.count, 1, 0, 50), die: damageDiceSides.includes(row.die as DamageDice['die']) ? row.die as DamageDice['die'] : 6, type: damageTypes.some(([key]) => key === row.type) ? row.type as DamageDice['type'] : '', bonus: integer(row.bonus, 0, -10000, 10000), ability: ability(row.ability), linkedAbility: row.linkedAbility === true, upcastDice: integer(row.upcastDice, 0, 0, 50), cantripScaling: row.cantripScaling === true };
  });
}
export function normalizeAttacks(value: unknown): CharacterAttack[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).slice(0, 100).map(item => {
    const row = record(item);
    let id = text(row.id, 80); if (!id || seen.has(id)) id = randomUUID(); seen.add(id);
    return { id, name: text(row.name, 120), available: row.available !== false, ability: ability(row.ability), proficient: Boolean(row.proficient), attackBonus: integer(row.attackBonus, 0, -10000, 10000), criticalFrom: row.criticalFrom === 18 || row.criticalFrom === 19 ? row.criticalFrom : 20, range: text(row.range, 200), notes: text(row.notes, 3000), damage: normalizeDamage(row.damage) };
  });
}
export function normalizeSpellRoll(value: unknown): SpellRoll {
  const row = record(value);
  return { kind: ['none', 'attack', 'save', 'damage', 'healing', 'effect'].includes(String(row.kind)) ? row.kind as SpellRoll['kind'] : 'none', available: row.available !== false, attackBonus: integer(row.attackBonus, 0, -10000, 10000), ability: ability(row.ability), saveBonus: integer(row.saveBonus, 0, -99, 99), attacks: integer(row.attacks, 1, 1, 20), upcastAttacks: integer(row.upcastAttacks, 0, 0, 10), cantripAttacks: row.cantripAttacks === true, preparation: row.preparation === 'prepared' ? 'prepared' : row.preparation === 'always' ? 'always' : 'known', onSave: row.onSave === 'half' ? 'half' : row.onSave === 'description' ? 'description' : 'none', saveAbility: ability(row.saveAbility) || 'dexterity', damage: normalizeDamage(row.damage) };
}
export function parseSheetRollSource(value: unknown): SheetRollSource {
  const row = record(value); const dice = record(row.bonusDice);
  if (typeof row.characterId !== 'string' || !row.characterId || row.characterId.length > 80 || typeof row.itemId !== 'string' || !row.itemId || row.itemId.length > 80 || !['attack', 'spell'].includes(String(row.type)) || !['attack', 'effect', 'combined'].includes(String(row.phase)) || !Number.isInteger(row.temporaryBonus) || Number(row.temporaryBonus) < -10000 || Number(row.temporaryBonus) > 10000 || !Number.isInteger(dice.count) || Number(dice.count) < 0 || Number(dice.count) > 50 || !damageDiceSides.includes(dice.die as DamageDice['die']) || typeof row.critical !== 'boolean') throw new Error('invalid_dice_request');
  if (row.phase === 'combined') {
    const extra = record(row.effectBonusDice);
    if (row.critical !== false || !Number.isInteger(row.effectBonus) || Number(row.effectBonus) < -10000 || Number(row.effectBonus) > 10000 || !Number.isInteger(extra.count) || Number(extra.count) < 0 || Number(extra.count) > 50 || !damageDiceSides.includes(extra.die as DamageDice['die'])) throw new Error('invalid_dice_request');
  }
  if (row.spendSlot !== undefined && typeof row.spendSlot !== 'boolean') throw new Error('invalid_dice_request');
  if (row.castLevel !== undefined && (!Number.isInteger(row.castLevel) || Number(row.castLevel) < 0 || Number(row.castLevel) > 9)) throw new Error('invalid_dice_request');
  return { ...(row.spendSlot !== undefined ? { spendSlot: Boolean(row.spendSlot) } : {}), ...(row.castLevel !== undefined ? { castLevel: Number(row.castLevel) } : {}), characterId: row.characterId, itemId: row.itemId, type: row.type as SheetRollSource['type'], phase: row.phase as SheetRollSource['phase'], temporaryBonus: Number(row.temporaryBonus), bonusDice: { count: Number(dice.count), die: dice.die as DamageDice['die'] }, critical: row.critical, ...(row.phase === 'combined' ? { effectBonus: Number(row.effectBonus), effectBonusDice: { count: Number(record(row.effectBonusDice).count), die: record(row.effectBonusDice).die as DamageDice['die'] } } : {}) };
}
