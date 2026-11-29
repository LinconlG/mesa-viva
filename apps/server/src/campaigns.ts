import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Database } from './database.js';
import type { CharacterSheet } from '@mesa-viva/protocol';
import { deriveSheet } from '@mesa-viva/domain';
import { normalizeAutomation } from './sheetAutomation.js';
import { normalizeAttacks, normalizeSpellRoll } from './sheetCombat.js';
import { listObstacles } from './obstacles.js';
import { readVision } from './vision.js';
import { readLighting } from './lighting.js';

export type CampaignRecord = {
  id: string;
  name: string;
  summary: string;
  inviteCode: string;
  roomOpen: boolean;
  archivedAt: string | null;
  createdAt: string;
  participantCount: number;
  pendingCount: number;
};

type CampaignRow = {
  id: string;
  name: string;
  summary: string;
  invite_code: string;
  room_open: number;
  archived_at: string | null;
  created_at: string;
  participant_count: number;
  pending_count: number;
};

export type ParticipantRecord = {
  id: string;
  displayName: string;
  createdAt: string;
};

export type JoinRequestRecord = {
  id: string;
  displayName: string;
  status: 'pending';
  createdAt: string;
};

export type CharacterRecord = {
  kind: 'character' | 'familiar' | 'summon';
  parentCharacterId: string | null;
  portraitAssetId: string | null;
  id: string;
  campaignId: string;
  participantId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
};

type CharacterRow = {
  character_kind: CharacterRecord['kind'];
  parent_character_id: string | null;
  portrait_asset_id: string | null;
  id: string;
  campaign_id: string;
  participant_id: string | null;
  name: string;
  created_at: string;
  updated_at: string;
};

const now = () => new Date().toISOString();
const tokenHash = (value: string) => createHash('sha256').update(value).digest('hex');

function mapCharacter(row: CharacterRow): CharacterRecord {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    participantId: row.participant_id,
    kind: row.character_kind ?? 'character',
    parentCharacterId: row.parent_character_id ?? null,
    portraitAssetId: row.portrait_asset_id ?? null,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function transaction<T>(db: Database, action: () => T): T {
  db.exec('BEGIN');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function mapCampaign(row: CampaignRow): CampaignRecord {
  return {
    id: row.id,
    name: row.name,
    summary: row.summary,
    inviteCode: row.invite_code,
    roomOpen: Boolean(row.room_open),
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    participantCount: Number(row.participant_count),
    pendingCount: Number(row.pending_count)
  };
}

export function listCampaigns(db: Database): CampaignRecord[] {
  const rows = db.prepare(`SELECT c.*,
    (SELECT count(*) FROM participants p WHERE p.campaign_id=c.id AND p.access_revoked_at IS NULL) participant_count,
    (SELECT count(*) FROM join_requests r WHERE r.campaign_id=c.id AND r.status='pending') pending_count
    FROM campaigns c ORDER BY c.archived_at IS NOT NULL, c.created_at`).all() as unknown as CampaignRow[];
  return rows.map(mapCampaign);
}

export function createCampaign(db: Database, input: { name: string; summary?: string }): CampaignRecord {
  const active = db.prepare('SELECT count(*) total FROM campaigns WHERE archived_at IS NULL').get() as { total: number };
  if (Number(active.total) >= 2) throw new Error('campaign_limit');
  const name = input.name.trim();
  if (name.length < 3 || name.length > 80) throw new Error('invalid_campaign_name');
  const id = randomUUID();
  const inviteCode = randomBytes(7).toString('base64url');
  const createdAt = now();
  db.prepare(`INSERT INTO campaigns(id,name,summary,invite_code,created_at,updated_at)
    VALUES (?,?,?,?,?,?)`).run(id, name, input.summary?.trim().slice(0, 240) ?? '', inviteCode, createdAt, createdAt);
  return listCampaigns(db).find(campaign => campaign.id === id)!;
}

export function updateCampaign(db: Database, campaignId: string, input: { name: string; summary?: string }): CampaignRecord {
  const name = input.name.trim();
  if (name.length < 3 || name.length > 80) throw new Error('invalid_campaign_name');
  const result = db.prepare('UPDATE campaigns SET name=?,summary=?,updated_at=? WHERE id=?')
    .run(name, input.summary?.trim().slice(0, 240) ?? '', now(), campaignId);
  if (!result.changes) throw new Error('campaign_not_found');
  return listCampaigns(db).find(campaign => campaign.id === campaignId)!;
}

export function setRoomOpen(db: Database, campaignId: string, open: boolean): CampaignRecord {
  const result = db.prepare('UPDATE campaigns SET room_open=?,updated_at=? WHERE id=? AND archived_at IS NULL').run(open ? 1 : 0, now(), campaignId);
  if (!result.changes) throw new Error('campaign_not_found');
  return listCampaigns(db).find(campaign => campaign.id === campaignId)!;
}

export function archiveCampaign(db: Database, campaignId: string): CampaignRecord {
  const stamp = now();
  const result = db.prepare('UPDATE campaigns SET archived_at=?,room_open=0,updated_at=? WHERE id=? AND archived_at IS NULL').run(stamp, stamp, campaignId);
  if (!result.changes) throw new Error('campaign_not_found');
  return listCampaigns(db).find(campaign => campaign.id === campaignId)!;
}

export function deleteCampaign(db: Database, campaignId: string, confirmationName: unknown) {
  return transaction(db, () => {
    const campaign = db.prepare('SELECT name FROM campaigns WHERE id=?').get(campaignId) as { name: string } | undefined;
    if (!campaign) throw new Error('campaign_not_found');
    if (typeof confirmationName !== 'string' || confirmationName !== campaign.name) throw new Error('campaign_delete_confirmation_mismatch');
    // Foreign keys cascade through participants/sessions, scenes and all campaign
    // content, including the image/audio BLOBs. A failure rolls back everything.
    db.prepare('DELETE FROM campaigns WHERE id=?').run(campaignId);
    return { id: campaignId };
  });
}

export function restoreCampaign(db: Database, campaignId: string): CampaignRecord {
  const archived = db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NOT NULL').get(campaignId);
  if (!archived) throw new Error('campaign_not_found');
  const active = db.prepare('SELECT count(*) total FROM campaigns WHERE archived_at IS NULL').get() as { total: number };
  if (Number(active.total) >= 2) throw new Error('campaign_limit');
  const result = db.prepare('UPDATE campaigns SET archived_at=NULL,updated_at=? WHERE id=? AND archived_at IS NOT NULL').run(now(), campaignId);
  if (!result.changes) throw new Error('campaign_not_found');
  return listCampaigns(db).find(campaign => campaign.id === campaignId)!;
}

export function exportCampaign(db: Database, campaignId: string) {
  const campaign = db.prepare(`SELECT id,name,summary,invite_code inviteCode,room_open roomOpen,
    archived_at archivedAt,created_at createdAt,updated_at updatedAt FROM campaigns WHERE id=?`).get(campaignId) as Record<string, unknown> | undefined;
  if (!campaign) throw new Error('campaign_not_found');
  const participants = db.prepare(`SELECT id,display_name displayName,access_revoked_at accessRevokedAt,
    created_at createdAt,updated_at updatedAt FROM participants WHERE campaign_id=? ORDER BY created_at`).all(campaignId);
  const characters = db.prepare(`SELECT id,participant_id participantId,name,character_kind kind,parent_character_id parentCharacterId,portrait_asset_id portraitAssetId,npc_template_id sourceTemplateId,sheet_json sheetJson,created_at createdAt,updated_at updatedAt
    FROM characters WHERE campaign_id=? ORDER BY name COLLATE NOCASE`).all(campaignId) as Array<Record<string, unknown>>;
  const joinRequests = db.prepare(`SELECT id,display_name displayName,status,participant_id participantId,
    created_at createdAt,resolved_at resolvedAt,claimed_at claimedAt FROM join_requests WHERE campaign_id=? ORDER BY created_at`).all(campaignId);
  const npcTemplates = db.prepare('SELECT id,name,sheet_json sheetJson,created_at createdAt,updated_at updatedAt FROM npc_templates WHERE campaign_id=? ORDER BY name COLLATE NOCASE').all(campaignId) as Array<Record<string, unknown>>;
  const scenes = db.prepare(`SELECT id,name,status,grid_kind gridKind,grid_size gridSize,
    meters_per_cell metersPerCell,snap_enabled snapEnabled,image_name imageName,layers_json layersJson,created_at createdAt,updated_at updatedAt
    FROM scenes WHERE campaign_id=? ORDER BY status='active' DESC,created_at`).all(campaignId) as Record<string, unknown>[];
  return {
    format: 'mesa-viva-campaign',
    version: 1,
    exportedAt: now(),
    campaign: { ...campaign, roomOpen: Boolean(campaign.roomOpen) },
    participants,
    npcTemplates: npcTemplates.map(template => {
      const { sheetJson, ...summary } = template;
      let sheet: unknown = defaultCharacterSheet;
      try { sheet = normalizeCharacterSheet(JSON.parse(String(sheetJson))); } catch { /* use defaults */ }
      return { ...summary, sheet };
    }),
    characters: characters.map(character => {
      const { sheetJson, ...summary } = character;
      let sheet: unknown = defaultCharacterSheet;
      try { sheet = normalizeCharacterSheet(JSON.parse(String(sheetJson))); } catch { /* use defaults */ }
      return { ...summary, sheet };
    }),
    joinRequests,
    diceRolls: (db.prepare('SELECT roll_json roll FROM dice_rolls WHERE campaign_id=? ORDER BY rowid').all(campaignId) as { roll: string }[]).map(row => JSON.parse(row.roll) as unknown),
    combat: (db.prepare('SELECT sc.state_json state FROM scene_combat sc JOIN scenes s ON s.id=sc.scene_id WHERE s.campaign_id=?').all(campaignId) as { state: string }[]).map(row => JSON.parse(row.state) as unknown),
    combatCommands: db.prepare('SELECT cc.scene_id sceneId,cc.command_id commandId,cc.request_json request,cc.created_at createdAt FROM combat_commands cc JOIN scenes s ON s.id=cc.scene_id WHERE s.campaign_id=? ORDER BY cc.created_at').all(campaignId),
    movementCommands: db.prepare('SELECT m.* FROM token_move_commands m JOIN scenes s ON s.id=m.scene_id WHERE s.campaign_id=? ORDER BY m.rowid').all(campaignId),
    tableAreas: (db.prepare('SELECT a.areas_json areas FROM scene_table_areas a JOIN scenes s ON s.id=a.scene_id WHERE s.campaign_id=?').all(campaignId) as { areas: string }[]).flatMap(row => JSON.parse(row.areas) as unknown[]),
    notebook: db.prepare("SELECT * FROM notebook_entries WHERE campaign_id=? AND (kind='journal' OR owner_key='admin')").all(campaignId),
    soundAssets: db.prepare('SELECT * FROM sound_assets WHERE campaign_id=? ORDER BY created_at').all(campaignId).map(row => { const { file, ...metadata } = row; return { ...metadata, fileBase64: Buffer.from(file as Uint8Array).toString('base64') }; }),
    soundState: db.prepare('SELECT state_json state FROM sound_state WHERE campaign_id=?').get(campaignId),
    soundPlaylists: (db.prepare('SELECT playlist_json playlist FROM sound_playlists WHERE campaign_id=?').all(campaignId) as { playlist: string }[]).map(row => JSON.parse(row.playlist) as unknown),
    sceneSounds: db.prepare('SELECT a.* FROM scene_sound_settings a JOIN scenes s ON s.id=a.scene_id WHERE s.campaign_id=?').all(campaignId),
    voiceSettings: db.prepare('SELECT settings_json settings FROM voice_settings WHERE campaign_id=?').get(campaignId),
    combatVitals: db.prepare('SELECT * FROM combat_vitals WHERE campaign_id=?').all(campaignId),
    vitalsHistory: db.prepare('SELECT h.* FROM combat_vitals_history h JOIN combat_vitals v ON v.entity_key=h.entity_key WHERE v.campaign_id=? ORDER BY h.rowid').all(campaignId),
    scenes: scenes.map(scene => {
      const { layersJson, ...summary } = scene;
      return { ...summary, snapEnabled: Boolean(scene.snapEnabled), layers: JSON.parse(String(layersJson)) as unknown, obstacles: listObstacles(db, String(scene.id)), vision: readVision(db, String(scene.id)), lighting: readLighting(db, String(scene.id)) };
    })
  };
}

export function rotateInvite(db: Database, campaignId: string): CampaignRecord {
  const result = db.prepare('UPDATE campaigns SET invite_code=?,updated_at=? WHERE id=? AND archived_at IS NULL').run(randomBytes(7).toString('base64url'), now(), campaignId);
  if (!result.changes) throw new Error('campaign_not_found');
  return listCampaigns(db).find(campaign => campaign.id === campaignId)!;
}

export function previewInvite(db: Database, inviteCode: string) {
  const campaign = db.prepare('SELECT name,room_open roomOpen FROM campaigns WHERE invite_code=? AND archived_at IS NULL').get(inviteCode) as { name: string; roomOpen: number } | undefined;
  if (!campaign) throw new Error('invite_not_found');
  return { campaignName: campaign.name, roomOpen: Boolean(campaign.roomOpen) };
}

export function requestJoin(db: Database, inviteCode: string, displayName: string) {
  const campaign = db.prepare('SELECT id,name,room_open FROM campaigns WHERE invite_code=? AND archived_at IS NULL').get(inviteCode) as { id: string; name: string; room_open: number } | undefined;
  if (!campaign) throw new Error('invite_not_found');
  if (!campaign.room_open) throw new Error('room_closed');
  const name = displayName.trim();
  if (name.length < 2 || name.length > 40) throw new Error('invalid_display_name');
  const claimCode = randomBytes(24).toString('base64url');
  const request = { id: randomUUID(), campaignId: campaign.id, campaignName: campaign.name, displayName: name, status: 'pending' as const, createdAt: now() };
  db.prepare(`INSERT INTO join_requests(id,campaign_id,display_name,status,claim_hash,created_at) VALUES (?,?,?,'pending',?,?)`).run(request.id, request.campaignId, request.displayName, tokenHash(claimCode), request.createdAt);
  return { ...request, claimCode };
}

export function listJoinRequests(db: Database, campaignId: string): JoinRequestRecord[] {
  return db.prepare(`SELECT id,display_name displayName,status,created_at createdAt
    FROM join_requests WHERE campaign_id=? AND status='pending' ORDER BY created_at`).all(campaignId) as unknown as JoinRequestRecord[];
}

export function listParticipants(db: Database, campaignId: string): ParticipantRecord[] {
  return db.prepare(`SELECT id,display_name displayName,created_at createdAt
    FROM participants WHERE campaign_id=? AND access_revoked_at IS NULL ORDER BY created_at`).all(campaignId) as unknown as ParticipantRecord[];
}

export function listCharacters(db: Database, campaignId: string): CharacterRecord[] {
  const rows = db.prepare(`SELECT id,campaign_id,participant_id,name,character_kind,parent_character_id,portrait_asset_id,created_at,updated_at
    FROM characters WHERE campaign_id=? ORDER BY name COLLATE NOCASE`).all(campaignId) as unknown as CharacterRow[];
  return rows.map(mapCharacter);
}

export function createCharacter(db: Database, campaignId: string, input: { name: string; participantId?: string | null; kind?: CharacterRecord['kind']; parentCharacterId?: string | null }): CharacterRecord {
  const campaign = db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId);
  if (!campaign) throw new Error('campaign_not_found');
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) throw new Error('invalid_character_name');
  const kind = input.kind ?? 'character';
  if (!['character', 'familiar', 'summon'].includes(kind)) throw new Error('invalid_character_kind');
  const parent = kind !== 'character' ? db.prepare("SELECT id,participant_id participantId FROM characters WHERE id=? AND campaign_id=? AND character_kind='character'").get(input.parentCharacterId ?? '', campaignId) as { id: string; participantId: string | null } | undefined : undefined;
  if (kind !== 'character' && !parent) throw new Error('invalid_companion_parent');
  const participantId = input.participantId === undefined ? parent?.participantId ?? null : input.participantId;
  if (participantId) assertParticipantInCampaign(db, participantId, campaignId);
  const id = randomUUID();
  const stamp = now();
  db.prepare(`INSERT INTO characters(id,campaign_id,participant_id,name,character_kind,parent_character_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`)
    .run(id, campaignId, participantId, name, kind, parent?.id ?? null, stamp, stamp);
  return mapCharacter(db.prepare('SELECT * FROM characters WHERE id=?').get(id) as unknown as CharacterRow);
}

export function assignCharacter(db: Database, characterId: string, participantId: string | null): CharacterRecord {
  const character = db.prepare('SELECT id,campaign_id campaignId FROM characters WHERE id=?').get(characterId) as { id: string; campaignId: string } | undefined;
  if (!character) throw new Error('character_not_found');
  if (participantId) assertParticipantInCampaign(db, participantId, character.campaignId);
  db.prepare('UPDATE characters SET participant_id=?,updated_at=? WHERE id=?').run(participantId, now(), characterId);
  return mapCharacter(db.prepare('SELECT * FROM characters WHERE id=?').get(characterId) as unknown as CharacterRow);
}

const defaultAbilities = { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 };
const abilityKeys = Object.keys(defaultAbilities) as Array<keyof typeof defaultAbilities>;
const skillKeys = ['acrobatics', 'animalHandling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleightOfHand', 'stealth', 'survival'] as const;
const defaultSavingThrows = Object.fromEntries(abilityKeys.map(key => [key, false])) as CharacterSheet['savingThrowProficiencies'];
const defaultSkills = Object.fromEntries(skillKeys.map(key => [key, 0])) as CharacterSheet['skillProficiencies'];
export const defaultCharacterSheet: CharacterSheet = {
  combatAttacks: [],
  inventory: [], resources: [],
  age: '', height: '', weight: '', eyes: '', skin: '', hair: '', attackRows: Array.from({ length: 3 }, () => ({ name: '', bonus: '', damageType: '' })),
  allies: '', organizationSymbol: '', treasure: '', additionalFeatures: '',
  playerName: '', species: '', background: '', className: '', subclass: '', alignment: '', level: 1, experience: 0, inspiration: false, proficiencyBonus: 2,
  abilities: defaultAbilities, savingThrowProficiencies: defaultSavingThrows, skillProficiencies: defaultSkills,
  armorClass: 10, initiative: 0, speed: { walking: 9, flying: 0, swimming: 0, climbing: 0, burrowing: 0 },
  hitPoints: { current: 1, maximum: 1, temporary: 0 }, hitDice: { die: 'd8', total: 1, remaining: 1 }, deathSaves: { successes: 0, failures: 0 }, exhaustion: 0,
  passivePerception: 10, passiveInvestigation: 10, passiveInsight: 10, defensesAndConditions: '', proficienciesAndLanguages: '', attacks: '', features: '',
  equipment: '', currency: { copper: 0, silver: 0, electrum: 0, gold: 0, platinum: 0 }, personalityTraits: '', ideals: '', bonds: '', flaws: '', appearance: '', backstory: '', alliesAndTreasure: '', notes: '',
  spellcasting: { automaticBonuses: true, activeLevels: [], spells: [], className: '', ability: '', saveDC: 10, attackBonus: 0, preparationNotes: '', slots: Array.from({ length: 9 }, (_, index) => ({ level: index + 1, maximum: 0, expended: 0 })), levels: Array.from({ length: 10 }, (_, level) => ({ level, spells: '' })) }
};

const text = (value: unknown, maximum = 10000) => typeof value === 'string' ? value.slice(0, maximum) : '';
const number = (value: unknown, fallback: number, minimum: number, maximum: number) => Number.isFinite(Number(value)) ? Math.max(minimum, Math.min(maximum, Number(value))) : fallback;
export function normalizeCharacterSheet(value: unknown): CharacterSheet {
  const sheet = value && typeof value === 'object' ? value as Partial<CharacterSheet> & Record<string, unknown> : {};
  const abilities = sheet.abilities && typeof sheet.abilities === 'object' ? sheet.abilities : defaultAbilities;
  const hitPoints = sheet.hitPoints && typeof sheet.hitPoints === 'object' ? sheet.hitPoints : defaultCharacterSheet.hitPoints;
  const speed = sheet.speed && typeof sheet.speed === 'object' ? sheet.speed : { ...defaultCharacterSheet.speed, walking: number(sheet.speed, 9, 0, 999) };
  const hitDice = sheet.hitDice && typeof sheet.hitDice === 'object' ? sheet.hitDice : defaultCharacterSheet.hitDice;
  const deathSaves = sheet.deathSaves && typeof sheet.deathSaves === 'object' ? sheet.deathSaves : defaultCharacterSheet.deathSaves;
  const currency = sheet.currency && typeof sheet.currency === 'object' ? sheet.currency : defaultCharacterSheet.currency;
  const saves = sheet.savingThrowProficiencies && typeof sheet.savingThrowProficiencies === 'object' ? sheet.savingThrowProficiencies : defaultSavingThrows;
  const skills = sheet.skillProficiencies && typeof sheet.skillProficiencies === 'object' ? sheet.skillProficiencies : defaultSkills;
  const spellcasting = sheet.spellcasting && typeof sheet.spellcasting === 'object' ? sheet.spellcasting : defaultCharacterSheet.spellcasting;
  return deriveSheet({
    automation: normalizeAutomation(sheet.automation ?? (!Object.keys(sheet).length ? { armor: 'unarmored' } : undefined)),
    playerName: text(sheet.playerName, 80), species: text(sheet.species, 80), background: text(sheet.background, 80), className: text(sheet.className, 80), subclass: text(sheet.subclass, 80), alignment: text(sheet.alignment, 80),
    inventory: (Array.isArray(sheet.inventory) ? sheet.inventory : []).filter(item => item && typeof item === 'object').slice(0, 200).map(item => ({
      id: text(item.id, 80) || randomUUID(), name: text(item.name, 120), quantity: Math.round(number(item.quantity, 1, 0, 99999)),
      equipped: Boolean(item.equipped), attuned: Boolean(item.attuned), notes: text(item.notes, 3000)
    })),
    resources: (Array.isArray(sheet.resources) ? sheet.resources : []).filter(item => item && typeof item === 'object').slice(0, 100).map(item => {
      const maximum = Math.round(number(item.maximum, 1, 0, 99999));
      return { id: text(item.id, 80) || randomUUID(), name: text(item.name, 120), maximum, current: Math.round(number(item.current, maximum, 0, maximum)), recovery: item.recovery === 'short-rest' || item.recovery === 'long-rest' ? item.recovery : 'manual', notes: text(item.notes, 3000) };
    }),
    age: text(sheet.age, 80), height: text(sheet.height, 80), weight: text(sheet.weight, 80), eyes: text(sheet.eyes, 80), skin: text(sheet.skin, 80), hair: text(sheet.hair, 80),
    attackRows: Array.from({ length: 3 }, (_, index) => { const row = Array.isArray(sheet.attackRows) ? sheet.attackRows[index] : undefined; return { name: text(row?.name, 120), bonus: text(row?.bonus, 80), damageType: text(row?.damageType, 120) }; }),
    combatAttacks: normalizeAttacks(sheet.combatAttacks),
    allies: text(sheet.allies), organizationSymbol: text(sheet.organizationSymbol), treasure: text(sheet.treasure), additionalFeatures: text(sheet.additionalFeatures),
    level: Math.round(number(sheet.level, 1, 1, 20)), experience: Math.round(number(sheet.experience, 0, 0, 99_999_999)), inspiration: Boolean(sheet.inspiration), proficiencyBonus: Math.round(number(sheet.proficiencyBonus, 2, 0, 20)),
    abilities: {
      strength: Math.round(number(abilities.strength, 10, 1, 30)), dexterity: Math.round(number(abilities.dexterity, 10, 1, 30)),
      constitution: Math.round(number(abilities.constitution, 10, 1, 30)), intelligence: Math.round(number(abilities.intelligence, 10, 1, 30)),
      wisdom: Math.round(number(abilities.wisdom, 10, 1, 30)), charisma: Math.round(number(abilities.charisma, 10, 1, 30))
    },
    savingThrowProficiencies: Object.fromEntries(abilityKeys.map(key => [key, Boolean(saves[key])])) as CharacterSheet['savingThrowProficiencies'],
    skillProficiencies: Object.fromEntries(skillKeys.map(key => [key, Math.round(number(skills[key], 0, 0, 2)) as 0 | 1 | 2])) as CharacterSheet['skillProficiencies'],
    armorClass: Math.round(number(sheet.armorClass, 10, 0, 99)), initiative: number(sheet.initiative, 0, -99, 99),
    speed: { walking: number(speed.walking, 9, 0, 999), flying: number(speed.flying, 0, 0, 999), swimming: number(speed.swimming, 0, 0, 999), climbing: number(speed.climbing, 0, 0, 999), burrowing: number(speed.burrowing, 0, 0, 999) },
    hitPoints: { current: Math.round(number(hitPoints.current, 1, -9999, 99999)), maximum: Math.round(number(hitPoints.maximum, 1, 1, 99999)), temporary: Math.round(number(hitPoints.temporary, 0, 0, 99999)) },
    hitDice: { die: text(hitDice.die, 8) || 'd8', total: Math.round(number(hitDice.total, 1, 0, 99)), remaining: Math.round(number(hitDice.remaining, 1, 0, 99)) },
    deathSaves: { successes: Math.round(number(deathSaves.successes, 0, 0, 3)), failures: Math.round(number(deathSaves.failures, 0, 0, 3)) }, exhaustion: Math.round(number(sheet.exhaustion, 0, 0, 6)),
    passivePerception: Math.round(number(sheet.passivePerception, 10, 0, 99)), passiveInvestigation: Math.round(number(sheet.passiveInvestigation, 10, 0, 99)), passiveInsight: Math.round(number(sheet.passiveInsight, 10, 0, 99)),
    defensesAndConditions: text(sheet.defensesAndConditions), proficienciesAndLanguages: text(sheet.proficienciesAndLanguages), attacks: text(sheet.attacks), features: text(sheet.features), equipment: text(sheet.equipment),
    currency: { copper: Math.round(number(currency.copper, 0, 0, 99_999_999)), silver: Math.round(number(currency.silver, 0, 0, 99_999_999)), electrum: Math.round(number(currency.electrum, 0, 0, 99_999_999)), gold: Math.round(number(currency.gold, 0, 0, 99_999_999)), platinum: Math.round(number(currency.platinum, 0, 0, 99_999_999)) },
    personalityTraits: text(sheet.personalityTraits), ideals: text(sheet.ideals), bonds: text(sheet.bonds), flaws: text(sheet.flaws), appearance: text(sheet.appearance), backstory: text(sheet.backstory), alliesAndTreasure: text(sheet.alliesAndTreasure), notes: text(sheet.notes),
    spellcasting: {
      automaticBonuses: spellcasting.automaticBonuses === true,
      activeLevels: [...new Set((Array.isArray(spellcasting.activeLevels) ? spellcasting.activeLevels : []).filter(level => Number.isInteger(level) && level >= 0 && level <= 9))],
      spells: (Array.isArray(spellcasting.spells) ? spellcasting.spells : []).filter(spell => spell && typeof spell === 'object').slice(0, 200).map(spell => ({
        id: text(spell.id, 80) || randomUUID(), level: Math.round(number(spell.level, 0, 0, 9)), name: text(spell.name, 120), school: text(spell.school, 80),
        castingTime: text(spell.castingTime, 200), range: text(spell.range, 200), duration: text(spell.duration, 200),
        components: { verbal: Boolean(spell.components?.verbal), somatic: Boolean(spell.components?.somatic), material: Boolean(spell.components?.material), materials: text(spell.components?.materials, 1000) },
        ritual: Boolean(spell.ritual), concentration: Boolean(spell.concentration), prepared: Boolean(spell.prepared), description: text(spell.description), higherLevels: text(spell.higherLevels), roll: normalizeSpellRoll(spell.roll)
      })),
      className: text(spellcasting.className, 80), ability: abilityKeys.includes(spellcasting.ability as keyof typeof defaultAbilities) ? spellcasting.ability as CharacterSheet['spellcasting']['ability'] : '',
      saveDC: Math.round(number(spellcasting.saveDC, 10, 0, 99)), attackBonus: number(spellcasting.attackBonus, 0, -99, 99), preparationNotes: text(spellcasting.preparationNotes ?? sheet.spells),
      slots: Array.from({ length: 9 }, (_, index) => { const level = index + 1; const source = Array.isArray(spellcasting.slots) ? spellcasting.slots.find(slot => slot?.level === level) : undefined; return { level, maximum: Math.round(number(source?.maximum, 0, 0, 99)), expended: Math.round(number(source?.expended, 0, 0, Math.round(number(source?.maximum, 0, 0, 99)))) }; }),
      levels: Array.from({ length: 10 }, (_, level) => ({ level, spells: text(Array.isArray(spellcasting.levels) ? spellcasting.levels.find(item => item?.level === level)?.spells : '') }))
    }
  });
}

export function getCharacterSheet(db: Database, characterId: string) {
  const row = db.prepare('SELECT id,campaign_id campaignId,participant_id participantId,name,sheet_json sheetJson,created_at createdAt,updated_at updatedAt FROM characters WHERE id=?').get(characterId) as { id: string; campaignId: string; participantId: string | null; name: string; sheetJson: string; createdAt: string; updatedAt: string } | undefined;
  if (!row) throw new Error('character_not_found');
  let parsed: unknown = null;
  try { parsed = JSON.parse(row.sheetJson); } catch { /* use defaults */ }
  const character = mapCharacter(db.prepare('SELECT * FROM characters WHERE id=?').get(characterId) as unknown as CharacterRow);
  return { character, sheet: normalizeCharacterSheet(parsed) };
}

export function updateCharacterSheet(db: Database, characterId: string, value: unknown) {
  const sheet = normalizeCharacterSheet(value);
  const result = db.prepare('UPDATE characters SET sheet_json=?,updated_at=? WHERE id=?').run(JSON.stringify(sheet), now(), characterId);
  if (!result.changes) throw new Error('character_not_found');
  return getCharacterSheet(db, characterId);
}

function assertParticipantInCampaign(db: Database, participantId: string, campaignId: string) {
  const participant = db.prepare('SELECT id FROM participants WHERE id=? AND campaign_id=? AND access_revoked_at IS NULL').get(participantId, campaignId);
  if (!participant) throw new Error('participant_not_found');
}

export function approveJoin(db: Database, requestId: string, options: { participantId?: string; characterId?: string; characterName?: string } = {}) {
  const request = db.prepare(`SELECT id,campaign_id campaignId,display_name displayName FROM join_requests WHERE id=? AND status='pending'`).get(requestId) as { id: string; campaignId: string; displayName: string } | undefined;
  if (!request) throw new Error('request_not_found');
  return transaction(db, () => {
    let participantId = options.participantId;
    if (participantId) assertParticipantInCampaign(db, participantId, request.campaignId);
    else {
      const active = db.prepare('SELECT count(*) total FROM participants WHERE campaign_id=? AND access_revoked_at IS NULL').get(request.campaignId) as { total: number };
      if (Number(active.total) >= 6) throw new Error('participant_limit');
      participantId = randomUUID();
      const stamp = now();
      db.prepare(`INSERT INTO participants(id,campaign_id,display_name,created_at,updated_at) VALUES (?,?,?,?,?)`).run(participantId, request.campaignId, request.displayName, stamp, stamp);
    }
    let characterId: string | null = null;
    if (options.characterId) {
      const existing = db.prepare('SELECT id FROM characters WHERE id=? AND campaign_id=?').get(options.characterId, request.campaignId);
      if (!existing) throw new Error('character_not_found');
      db.prepare('UPDATE characters SET participant_id=?,updated_at=? WHERE id=?').run(participantId, now(), options.characterId);
      characterId = options.characterId;
    } else if (options.characterName?.trim()) {
      characterId = createCharacter(db, request.campaignId, { name: options.characterName, participantId }).id;
    }
    const stamp = now();
    db.prepare(`UPDATE join_requests SET status='approved',participant_id=?,resolved_at=? WHERE id=?`).run(participantId, stamp, requestId);
    return { participantId, characterId, campaignId: request.campaignId };
  });
}

export function rejectJoin(db: Database, requestId: string) {
  const request = db.prepare(`SELECT campaign_id campaignId FROM join_requests WHERE id=? AND status='pending'`).get(requestId) as { campaignId: string } | undefined;
  if (!request) throw new Error('request_not_found');
  db.prepare(`UPDATE join_requests SET status='rejected',resolved_at=? WHERE id=?`).run(now(), requestId);
  return { campaignId: request.campaignId };
}

export function claimApprovedJoin(db: Database, requestId: string, claimCode: string) {
  const request = db.prepare(`SELECT participant_id participantId,status,claimed_at claimedAt FROM join_requests WHERE id=? AND claim_hash=?`).get(requestId, tokenHash(claimCode)) as { participantId: string | null; status: string; claimedAt: string | null } | undefined;
  if (!request) throw new Error('request_not_found');
  if (request.status === 'pending') return { status: 'pending' as const };
  if (request.status !== 'approved' || !request.participantId || request.claimedAt) throw new Error('request_unavailable');
  const sessionToken = randomBytes(32).toString('base64url');
  const stamp = now();
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 90).toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO browser_sessions(id,participant_id,token_hash,expires_at,created_at,last_seen_at) VALUES (?,?,?,?,?,?)`).run(randomUUID(), request.participantId, tokenHash(sessionToken), expiresAt, stamp, stamp);
    db.prepare('UPDATE join_requests SET claimed_at=? WHERE id=?').run(stamp, requestId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { status: 'approved' as const, sessionToken, expiresAt };
}

export function revokeParticipant(db: Database, participantId: string) {
  const participant = db.prepare('SELECT campaign_id campaignId FROM participants WHERE id=? AND access_revoked_at IS NULL').get(participantId) as { campaignId: string } | undefined;
  if (!participant) throw new Error('participant_not_found');
  const stamp = now();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE participants SET access_revoked_at=?,updated_at=? WHERE id=?').run(stamp, stamp, participantId);
    db.prepare('UPDATE browser_sessions SET revoked_at=? WHERE participant_id=? AND revoked_at IS NULL').run(stamp, participantId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { campaignId: participant.campaignId };
}

export function recoverSession(db: Database, rawToken: string) {
  if (!rawToken) return null;
  const row = db.prepare(`SELECT s.id sessionId,p.id participantId,p.display_name displayName,
    c.id campaignId,c.name campaignName,c.invite_code inviteCode,c.room_open roomOpen
    FROM browser_sessions s JOIN participants p ON p.id=s.participant_id JOIN campaigns c ON c.id=p.campaign_id
    WHERE s.token_hash=? AND s.revoked_at IS NULL AND p.access_revoked_at IS NULL AND c.archived_at IS NULL AND s.expires_at > ?`).get(tokenHash(rawToken), now()) as { sessionId: string; participantId: string; displayName: string; campaignId: string; campaignName: string; inviteCode: string; roomOpen: number } | undefined;
  if (!row) return null;
  db.prepare('UPDATE browser_sessions SET last_seen_at=? WHERE id=?').run(now(), row.sessionId);
  return { ...row, roomOpen: Boolean(row.roomOpen), characters: listCharacters(db, row.campaignId).filter(character => character.participantId === row.participantId) };
}

export function setAdminPassword(db: Database, password: string) {
  if (password.length < 10) throw new Error('weak_password');
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  db.prepare(`INSERT INTO admin_credentials(id,password_salt,password_hash,updated_at) VALUES (1,?,?,?)
    ON CONFLICT(id) DO UPDATE SET password_salt=excluded.password_salt,password_hash=excluded.password_hash,updated_at=excluded.updated_at`).run(salt.toString('hex'), hash.toString('hex'), now());
}

export function verifyAdminPassword(db: Database, password: string) {
  const row = db.prepare('SELECT password_salt,password_hash FROM admin_credentials WHERE id=1').get() as { password_salt: string; password_hash: string } | undefined;
  if (!row) return false;
  const candidate = scryptSync(password, Buffer.from(row.password_salt, 'hex'), 64);
  const expected = Buffer.from(row.password_hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
