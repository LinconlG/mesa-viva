import { randomUUID } from 'node:crypto';
import type { CharacterSummary } from '@mesa-viva/protocol';
import type { Database } from './database.js';
import { createCharacter, defaultCharacterSheet, normalizeCharacterSheet, updateCharacterSheet } from './campaigns.js';
import { createSceneToken, getScene, moveSceneTokenAsMaster } from './scenes.js';

type TemplateRow = { id: string; campaignId: string; name: string; sheetJson: string; createdAt: string; updatedAt: string };
const select = 'SELECT id,campaign_id campaignId,name,sheet_json sheetJson,created_at createdAt,updated_at updatedAt FROM npc_templates';
const summary = (row: Omit<TemplateRow, 'sheetJson'>): CharacterSummary => ({ id: row.id, campaignId: row.campaignId, name: row.name, participantId: null, createdAt: row.createdAt, updatedAt: row.updatedAt });
function activeCampaign(db: Database, campaignId: string) {
  if (!db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId)) throw new Error('campaign_not_found');
}
function validName(value: string) {
  const name = value.trim();
  if (name.length < 2 || name.length > 60) throw new Error('invalid_character_name');
  return name;
}
export function listNpcTemplates(db: Database, campaignId: string) {
  return (db.prepare(`${select} WHERE campaign_id=? ORDER BY name COLLATE NOCASE`).all(campaignId) as unknown as TemplateRow[]).map(summary);
}
export function getNpcTemplate(db: Database, templateId: string) {
  const row = db.prepare(`${select} WHERE id=?`).get(templateId) as TemplateRow | undefined;
  if (!row) throw new Error('npc_template_not_found');
  let value: unknown = {};
  try { value = JSON.parse(row.sheetJson); } catch { /* use defaults */ }
  return { character: summary(row), sheet: normalizeCharacterSheet(value) };
}
export function createNpcTemplate(db: Database, campaignId: string, name: string) {
  activeCampaign(db, campaignId);
  const id = randomUUID(); const stamp = new Date().toISOString();
  db.prepare('INSERT INTO npc_templates(id,campaign_id,name,sheet_json,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id, campaignId, validName(name), JSON.stringify(defaultCharacterSheet), stamp, stamp);
  return getNpcTemplate(db, id);
}
export function updateNpcTemplate(db: Database, templateId: string, change: { name?: string; sheet?: unknown }) {
  const current = getNpcTemplate(db, templateId);
  activeCampaign(db, current.character.campaignId);
  const name = change.name === undefined ? current.character.name : validName(change.name);
  const sheet = change.sheet === undefined ? current.sheet : normalizeCharacterSheet(change.sheet);
  db.prepare('UPDATE npc_templates SET name=?,sheet_json=?,updated_at=? WHERE id=?').run(name, JSON.stringify(sheet), new Date().toISOString(), templateId);
  return getNpcTemplate(db, templateId);
}
export function deleteNpcTemplate(db: Database, templateId: string) {
  const template = getNpcTemplate(db, templateId);
  activeCampaign(db, template.character.campaignId);
  db.prepare('DELETE FROM npc_templates WHERE id=?').run(templateId);
}
export function instantiateNpcs(db: Database, sceneId: string, input: { templateId: string; count: number; hidden: boolean }) {
  const scene = getScene(db, sceneId);
  activeCampaign(db, scene.campaignId);
  const template = getNpcTemplate(db, input.templateId);
  if (template.character.campaignId !== scene.campaignId) throw new Error('npc_template_not_found');
  if (!Number.isInteger(input.count) || input.count < 1 || input.count > 20) throw new Error('invalid_npc_count');
  if (scene.layers.tokens.locked) throw new Error('scene_layer_locked');
  const tokens = [];
  db.exec('BEGIN');
  try {
    const existing = Number((db.prepare('SELECT count(*) total FROM characters WHERE campaign_id=? AND npc_template_id=?').get(scene.campaignId, input.templateId) as { total: number }).total);
    for (let index = 0; index < input.count; index++) {
      const name = `${template.character.name.slice(0, 50)} ${existing + index + 1}`;
      const character = createCharacter(db, scene.campaignId, { name });
      updateCharacterSheet(db, character.id, template.sheet);
      db.prepare('UPDATE characters SET npc_template_id=? WHERE id=?').run(input.templateId, character.id);
      const token = createSceneToken(db, sceneId, { name, characterId: character.id });
      const columns = Math.ceil(Math.sqrt(input.count));
      const x = Math.max(0, Math.min(1, .5 + (index % columns - (columns - 1) / 2) * scene.gridSize * 1.5 / scene.imageWidth));
      const y = Math.max(0, Math.min(1, .5 + (Math.floor(index / columns) - (Math.ceil(input.count / columns) - 1) / 2) * scene.gridSize * 1.5 / scene.imageHeight));
      const moved = moveSceneTokenAsMaster(db, token.id, x, y);
      db.prepare('UPDATE scene_tokens SET hidden=? WHERE id=?').run(input.hidden ? 1 : 0, token.id);
      tokens.push({ ...moved, hidden: input.hidden });
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return { campaignId: scene.campaignId, tokens };
}
