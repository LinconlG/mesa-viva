import type { CharacterSheet } from '@mesa-viva/protocol';
const integer = (value: unknown, fallback = 0) => Number.isFinite(Number(value)) ? Math.max(-99, Math.min(99, Math.trunc(Number(value)))) : fallback;
export function normalizeAutomation(value: unknown): NonNullable<CharacterSheet['automation']> {
  const a = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const bonuses = (input: unknown) => Object.fromEntries(Object.entries(input && typeof input === 'object' ? input : {}).slice(0, 30).map(([key, value]) => [key, integer(value)]));
  const passive = bonuses(a.passiveBonuses);
  return { initiativeBonus: integer(a.initiativeBonus), proficiencyBonus: integer(a.proficiencyBonus), armor: ['manual', 'unarmored', 'light', 'medium', 'heavy', 'monk', 'barbarian'].includes(String(a.armor)) ? a.armor as NonNullable<CharacterSheet['automation']>['armor'] : 'manual', armorBase: Math.max(0, integer(a.armorBase, 10)), shield: Math.max(0, integer(a.shield)), armorBonus: integer(a.armorBonus), skillBonuses: bonuses(a.skillBonuses), saveBonuses: bonuses(a.saveBonuses), passiveBonuses: { perception: passive.perception ?? 0, investigation: passive.investigation ?? 0, insight: passive.insight ?? 0 } };
}
