import type { CharacterSheet, CharacterAttack, DamageDice, SheetRollSource } from '@mesa-viva/protocol';
export const damageTypes = [['acid', 'Ácido'], ['bludgeoning', 'Contundente'], ['cold', 'Frio'], ['fire', 'Fogo'], ['force', 'Energético'], ['lightning', 'Elétrico'], ['necrotic', 'Necrótico'], ['piercing', 'Perfurante'], ['poison', 'Veneno'], ['psychic', 'Psíquico'], ['radiant', 'Radiante'], ['slashing', 'Cortante'], ['thunder', 'Trovejante']] as const;
export const combatAbilities = [['strength', 'Força'], ['dexterity', 'Destreza'], ['constitution', 'Constituição'], ['intelligence', 'Inteligência'], ['wisdom', 'Sabedoria'], ['charisma', 'Carisma']] as const;
export const damageDiceSides = [4, 6, 8, 10, 12, 20, 100] as const;
export const abilityModifier = (score: number) => Math.floor((score - 10) / 2);
export function attackModifier(sheet: CharacterSheet, attack: CharacterAttack) { sheet = deriveSheet(sheet); return (attack.ability ? abilityModifier(sheet.abilities[attack.ability]) : 0) + (attack.proficient ? sheet.proficiencyBonus : 0) + attack.attackBonus; }
export function deriveSheet(sheet: CharacterSheet): CharacterSheet {
  const a = sheet.automation;
  if (!a) return sheet;
  const proficiencyBonus = 2 + Math.floor((sheet.level - 1) / 4) + a.proficiencyBonus;
  const dex = abilityModifier(sheet.abilities.dexterity);
  const armorClass = a.armor === 'manual' ? sheet.armorClass : (a.armor === 'unarmored' || a.armor === 'monk' || a.armor === 'barbarian' ? 10 : a.armorBase) + (a.armor === 'heavy' ? 0 : a.armor === 'medium' ? Math.min(2, dex) : dex) + (a.armor === 'monk' ? abilityModifier(sheet.abilities.wisdom) : a.armor === 'barbarian' ? abilityModifier(sheet.abilities.constitution) : 0) + (a.armor === 'monk' ? 0 : a.shield) + a.armorBonus;
  const passive = (key: 'perception' | 'investigation' | 'insight') => 10 + abilityModifier(sheet.abilities[key === 'investigation' ? 'intelligence' : 'wisdom']) + sheet.skillProficiencies[key] * proficiencyBonus + (a.skillBonuses[key] ?? 0) + a.passiveBonuses[key];
  return { ...sheet, proficiencyBonus, armorClass, initiative: dex + a.initiativeBonus, passivePerception: passive('perception'), passiveInvestigation: passive('investigation'), passiveInsight: passive('insight') };
}
export function castingMetrics(sheet: CharacterSheet, roll?: import('@mesa-viva/protocol').SpellRoll) {
  sheet = deriveSheet(sheet);
  const casting = sheet.spellcasting;
  const ability = roll?.ability || casting.ability;
  const modifier = ability ? abilityModifier(sheet.abilities[ability]) : 0;
  return casting.automaticBonuses || roll?.ability ? { attackBonus: modifier + sheet.proficiencyBonus, saveDC: 8 + modifier + sheet.proficiencyBonus + (roll?.saveBonus ?? 0) } : { attackBonus: casting.attackBonus, saveDC: casting.saveDC + (roll?.saveBonus ?? 0) };
}
export function damageFormula(sheet: CharacterSheet, damage: DamageDice[], critical = false) {
  const parts = damage.flatMap(part => {
    const bonus = part.bonus + (part.ability ? abilityModifier(sheet.abilities[part.ability]) : 0);
    return [...(part.count ? [`${part.count * (critical ? 2 : 1)}d${part.die}`] : []), ...(bonus ? [String(bonus)] : [])];
  });
  return (parts.join('+') || '0').replace(/\+-/g, '-');
}
export function sheetEffectSource(source: SheetRollSource, critical = false): SheetRollSource {
  return { ...source, phase: 'effect', critical, temporaryBonus: source.effectBonus ?? 0, bonusDice: source.effectBonusDice ?? { count: 0, die: 4 } };
}
export function sheetRollFormula(sheet: CharacterSheet, source: SheetRollSource): { expression: string; label: string; effectExpression?: string; criticalFrom?: number; attacks?: number } {
  sheet = deriveSheet(sheet);
  const attack = source.type === 'attack' ? sheet.combatAttacks?.find(item => item.id === source.itemId) : undefined;
  const spell = source.type === 'spell' ? sheet.spellcasting.spells.find(item => item.id === source.itemId) : undefined;
  const roll = spell?.roll;
  if ((!attack && !roll) || (attack && !attack.available) || (roll && (!roll.available || roll.kind === 'none'))) throw new Error('sheet_roll_unavailable');
  const canAttack = Boolean(attack || roll?.kind === 'attack');
  if (source.phase !== 'effect' && !canAttack) throw new Error('sheet_roll_unavailable');
  if (source.critical && (source.phase !== 'effect' || !canAttack)) throw new Error('invalid_dice_request');
  const castingAbility = roll?.ability || sheet.spellcasting.ability;
  if (roll && (roll.kind === 'attack' || roll.kind === 'save') && (sheet.spellcasting.automaticBonuses || roll.ability) && !castingAbility) throw new Error('sheet_roll_unavailable');
  if (spell && spell.level > 0 && roll?.preparation === 'prepared' && !spell.prepared) throw new Error('sheet_roll_unavailable');
  const castLevel = source.castLevel ?? spell?.level ?? 0;
  if (spell && (!Number.isInteger(castLevel) || castLevel < spell.level || castLevel > 9 || (!spell.level && castLevel !== 0))) throw new Error('invalid_dice_request');
  const extraLevels = spell ? castLevel - spell.level : 0;
  const tiers = [5, 11, 17].filter(level => sheet.level >= level).length;
  const attacks = roll?.kind === 'attack' ? (roll.attacks ?? 1) + extraLevels * (roll.upcastAttacks ?? 0) + (spell?.level === 0 && roll.cantripAttacks ? tiers : 0) : 1;
  if (attacks > 20) throw new Error('invalid_dice_request');
  const damage = (roll?.kind === 'effect' ? [] : attack?.damage ?? roll?.damage ?? []).map(part => ({ ...part, count: part.count + extraLevels * (part.upcastDice ?? 0) + (spell?.level === 0 && part.cantripScaling ? tiers * part.count : 0), ability: part.linkedAbility ? (attack ? attack.ability : castingAbility) : part.ability }));
  if (damage.some(part => part.linkedAbility && !part.ability)) throw new Error('sheet_roll_unavailable');
  if (source.phase !== 'attack' && !damage.length && roll?.kind !== 'save' && roll?.kind !== 'effect') throw new Error('sheet_roll_unavailable');
  let expression = source.phase !== 'effect' ? `1d20+${attack ? attackModifier(sheet, attack) : castingMetrics(sheet, roll).attackBonus + (roll?.attackBonus ?? 0)}` : damageFormula(sheet, damage, source.critical);
  if (source.temporaryBonus && (source.phase !== 'effect' || damage.length)) expression += `+${source.temporaryBonus}`;
  if (source.bonusDice.count && (source.phase !== 'effect' || damage.length)) expression += `+${source.bonusDice.count * (source.critical ? 2 : 1)}d${source.bonusDice.die}`;
  if (source.phase === 'combined') return { expression: expression.replace(/\+-/g, '-'), label: `${attack?.name ?? spell?.name ?? 'Ataque'}${spell?.level ? ` · círculo ${castLevel}` : ''} · Acerto + dano${attacks > 1 ? ` · ${attacks} ataques separados` : ''}`, effectExpression: sheetRollFormula(sheet, sheetEffectSource(source)).expression, criticalFrom: attack?.criticalFrom ?? 20, attacks };
  const save = spell?.roll?.kind === 'save' ? ` · CD ${castingMetrics(sheet, roll).saveDC} ${combatAbilities.find(([key]) => key === roll?.saveAbility)?.[1]} · sucesso: ${roll?.onSave === 'half' ? 'metade do dano' : roll?.onSave === 'description' ? 'ver descrição' : 'sem efeito'}` : '';
  const types = source.phase === 'effect' && roll?.kind !== 'healing' ? [...new Set(damage.map(part => damageTypes.find(([key]) => key === part.type)?.[1]).filter(Boolean))].join(' + ') : '';
  return { expression: expression.replace(/\+-/g, '-'), attacks, label: `${attack?.name ?? spell?.name ?? 'Ação'}${spell?.level ? ` · círculo ${castLevel}` : ''} · ${source.phase === 'attack' ? 'Acerto' : !damage.length ? 'Efeito sem dano' : roll?.kind === 'healing' ? 'Cura' : 'Dano'}${source.critical ? ' crítico' : ''}${types ? ` · ${types}` : ''}${save}` };
}

export type GridKind = 'square' | 'hex-pointy' | 'hex-flat' | 'none';
export type Point = Readonly<{ x: number; y: number }>;
export type Segment = Readonly<{ a: Point; b: Point }>;
export type MeasurementPolicy = 'grid' | 'alternating' | 'euclidean';
export type MapScale = { gridKind: GridKind; gridSize: number; gridOffsetX: number; gridOffsetY: number; metersPerCell: number; snapEnabled: boolean; imageWidth: number; imageHeight: number };

/** Map-aware snapping, matching the rendered square and hex pattern origins. */
export function snapMapPoint(point: Point, scene: MapScale): Point {
  const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
  if (!scene.snapEnabled || scene.gridKind === 'none') return { x: clamp01(point.x), y: clamp01(point.y) };
  const px = point.x * scene.imageWidth - scene.gridOffsetX; const py = point.y * scene.imageHeight - scene.gridOffsetY;
  const size = scene.gridSize;
  let x: number; let y: number;
  if (scene.gridKind === 'square') { x = Math.round(px / size - .5) * size + size / 2; y = Math.round(py / size - .5) * size + size / 2; }
  else {
    const radius = size / 2; const root3 = Math.sqrt(3);
    const originX = scene.gridKind === 'hex-pointy' ? root3 * radius / 2 : radius;
    const originY = scene.gridKind === 'hex-pointy' ? radius : root3 * radius / 2;
    const localX = px - originX; const localY = py - originY;
    const q = scene.gridKind === 'hex-pointy' ? (root3 * localX / 3 - localY / 3) / radius : 2 * localX / (3 * radius);
    const r = scene.gridKind === 'hex-pointy' ? 2 * localY / (3 * radius) : (-localX / 3 + root3 * localY / 3) / radius;
    const cell = cubeRound(q, r);
    x = originX + (scene.gridKind === 'hex-pointy' ? root3 * radius * (cell.q + cell.r / 2) : 1.5 * radius * cell.q);
    y = originY + (scene.gridKind === 'hex-pointy' ? 1.5 * radius * cell.r : root3 * radius * (cell.r + cell.q / 2));
  }
  return { x: clamp01((x + scene.gridOffsetX) / scene.imageWidth), y: clamp01((y + scene.gridOffsetY) / scene.imageHeight) };
}

export function measureMapPath(points: readonly Point[], scene: MapScale, policy: MeasurementPolicy = 'grid') {
  let diagonals = 0;
  const segments = points.slice(1).map((point, index) => {
    const previous = points[index]!;
    const dx = Math.abs(point.x - previous.x) * scene.imageWidth; const dy = Math.abs(point.y - previous.y) * scene.imageHeight;
    if (policy === 'euclidean') {
      const unit = scene.gridKind === 'hex-pointy' || scene.gridKind === 'hex-flat' ? scene.gridSize * Math.sqrt(3) / 2 : scene.gridSize;
      return Math.hypot(dx, dy) / unit * scene.metersPerCell;
    }
    let meters = movementMeters(previous, point, scene);
    if (policy === 'alternating' && scene.gridKind === 'square' && scene.snapEnabled) {
      const count = Math.floor(Math.min(dx, dy) / scene.gridSize + .000001);
      meters += (Math.floor((diagonals + count) / 2) - Math.floor(diagonals / 2)) * scene.metersPerCell;
      diagonals += count;
    }
    return meters;
  });
  return { segments, total: segments.reduce((sum, meters) => sum + meters, 0) };
}

/** Square diagonals cost one cell; hexes use axial distance; free movement is Euclidean. */
export function movementMeters(a: Point, b: Point, scene: { gridKind: GridKind; gridSize: number; metersPerCell: number; snapEnabled: boolean; imageWidth: number; imageHeight: number }) {
  const dx = (b.x - a.x) * scene.imageWidth; const dy = (b.y - a.y) * scene.imageHeight;
  if (!scene.snapEnabled || scene.gridKind === 'none') {
    const unit = scene.gridKind === 'hex-pointy' || scene.gridKind === 'hex-flat' ? scene.gridSize * Math.sqrt(3) / 2 : scene.gridSize;
    return Math.hypot(dx, dy) / unit * scene.metersPerCell;
  }
  if (scene.gridKind === 'square') return Math.max(Math.abs(dx), Math.abs(dy)) / scene.gridSize * scene.metersPerCell;
  const radius = scene.gridSize / 2;
  const q = scene.gridKind === 'hex-pointy' ? (Math.sqrt(3) * dx / 3 - dy / 3) / radius : 2 * dx / (3 * radius);
  const r = scene.gridKind === 'hex-pointy' ? 2 * dy / (3 * radius) : (-dx / 3 + Math.sqrt(3) * dy / 3) / radius;
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) * scene.metersPerCell;
}

const round = (value: number, step: number) => Math.round(value / step) * step;

/** Snap visual proof for all supported layouts. Hex math is axial and returns pixel centers. */
export function snapPoint(point: Point, grid: GridKind, size: number): Point {
  if (grid === 'none') return point;
  if (grid === 'square') return { x: Math.floor(point.x / size) * size + size / 2, y: Math.floor(point.y / size) * size + size / 2 };
  const radius = size / Math.sqrt(3);
  if (grid === 'hex-pointy') {
    const q = (Math.sqrt(3) / 3 * point.x - point.y / 3) / radius;
    const r = (2 * point.y / 3) / radius;
    const hex = cubeRound(q, r);
    return { x: radius * Math.sqrt(3) * (hex.q + hex.r / 2), y: radius * 1.5 * hex.r };
  }
  const q = (2 * point.x / 3) / radius;
  const r = (-point.x / 3 + Math.sqrt(3) / 3 * point.y) / radius;
  const hex = cubeRound(q, r);
  return { x: radius * 1.5 * hex.q, y: radius * Math.sqrt(3) * (hex.r + hex.q / 2) };
}

function cubeRound(q: number, r: number): {q: number; r: number} {
  let x = Math.round(q), z = Math.round(r), y = Math.round(-q-r);
  const dx=Math.abs(x-q),dy=Math.abs(y+q+r),dz=Math.abs(z-r);
  if(dx>dy&&dx>dz)x=-y-z;else if(dy>dz)y=-x-z;else z=-x-y;
  return {q:x,r:z};
}

/** Swept-circle collision: blocks crossing or ending within token radius of a wall. */
export function collidesWithWall(from: Point, to: Point, wall: Segment, radius = 0): boolean {
  return segmentsIntersect(from,to,wall.a,wall.b) || pointSegmentDistance(to,wall) <= radius || pointSegmentDistance(from,wall) <= radius;
}
function cross(a: Point,b: Point,c: Point){return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)}
function segmentsIntersect(a:Point,b:Point,c:Point,d:Point){const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);return ab1*ab2<=0&&cd1*cd2<=0}
function pointSegmentDistance(p:Point,s:Segment){const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y;const l2=dx*dx+dy*dy;if(l2===0)return Math.hypot(p.x-s.a.x,p.y-s.a.y);const t=Math.max(0,Math.min(1,((p.x-s.a.x)*dx+(p.y-s.a.y)*dy)/l2));return Math.hypot(p.x-(s.a.x+t*dx),p.y-(s.a.y+t*dy))}

export function raycastDistance(origin: Point, angle: number, obstacle: Segment, maximumDistance: number): number | null {
  const ray = { x: Math.cos(angle), y: Math.sin(angle) };
  const segment = { x: obstacle.b.x - obstacle.a.x, y: obstacle.b.y - obstacle.a.y };
  const offset = { x: obstacle.a.x - origin.x, y: obstacle.a.y - origin.y };
  const denominator = ray.x * segment.y - ray.y * segment.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const distance = (offset.x * segment.y - offset.y * segment.x) / denominator;
  const alongSegment = (offset.x * ray.y - offset.y * ray.x) / denominator;
  if (distance < 0 || distance > maximumDistance || alongSegment < 0 || alongSegment > 1) return null;
  return distance;
}

/** Visibility boundary from radial rays plus rays around every obstacle endpoint. */
export function visibilityPolygon(origin: Point, radius: number, obstacles: readonly Segment[], samples = 180): Point[] {
  const epsilon = 0.00001;
  const fullTurn = Math.PI * 2;
  const normalizeAngle = (angle: number) => (angle % fullTurn + fullTurn) % fullTurn;
  const angles: number[] = [];
  for (let index = 0; index < samples; index++) angles.push(index / samples * fullTurn);
  for (const obstacle of obstacles) {
    for (const endpoint of [obstacle.a, obstacle.b]) {
      const angle = Math.atan2(endpoint.y - origin.y, endpoint.x - origin.x);
      angles.push(normalizeAngle(angle - epsilon), normalizeAngle(angle), normalizeAngle(angle + epsilon));
    }
  }
  angles.sort((a,b) => a-b);
  const orderedAngles = angles.filter((angle,index) => index === 0 || Math.abs(angle - angles[index-1]!) > 1e-8);
  return orderedAngles.map(angle => {
    let distance = radius;
    for (const obstacle of obstacles) {
      const hit = raycastDistance(origin, angle, obstacle, radius);
      if (hit !== null && hit < distance) distance = hit;
    }
    return { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance };
  });
}

/** Linear voice curve from full-volume distance to silence. Walls never enter this calculation. */
export function attenuation(distance: number, fullVolumeDistance: number, maximumDistance: number): number {
  if (maximumDistance <= fullVolumeDistance) throw new RangeError('maximumDistance must exceed fullVolumeDistance');
  if (distance <= fullVolumeDistance) return 1;
  if (distance >= maximumDistance) return 0;
  return 1 - (distance - fullVolumeDistance) / (maximumDistance - fullVolumeDistance);
}
