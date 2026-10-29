import { randomUUID } from 'node:crypto';
import type { SceneLight } from '@mesa-viva/protocol';
import type { Database } from './database.js';

export function readLighting(db: Database, sceneId: string) {
  const config = db.prepare('SELECT ambient FROM scene_lighting WHERE scene_id=?').get(sceneId) as { ambient: 'bright' | 'dim' | 'dark' } | undefined;
  const sources = db.prepare(`SELECT l.id,l.name,l.token_id tokenId,COALESCE(t.x,l.x) x,COALESCE(t.y,l.y) y,l.bright_meters brightMeters,l.dim_meters dimMeters,l.enabled FROM scene_lights l LEFT JOIN scene_tokens t ON t.id=l.token_id WHERE l.scene_id=? ORDER BY l.rowid`).all(sceneId) as unknown as Array<Omit<SceneLight, 'enabled'> & { enabled: number }>;
  return { ambient: config?.ambient ?? 'bright', sources: sources.map(source => ({ ...source, enabled: Boolean(source.enabled) })) };
}
function editable(db: Database, sceneId: string) {
  const scene = db.prepare('SELECT s.campaign_id campaignId,s.layers_json layers FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL').get(sceneId) as { campaignId: string; layers: string } | undefined;
  if (!scene) throw new Error('scene_not_found');
  if (JSON.parse(scene.layers).lighting?.locked) throw new Error('scene_layer_locked');
  return scene.campaignId;
}
export function setAmbient(db: Database, sceneId: string, ambient: string) {
  const campaignId = editable(db, sceneId);
  if (!['bright', 'dim', 'dark'].includes(ambient)) throw new Error('invalid_lighting');
  db.prepare('INSERT INTO scene_lighting(scene_id,ambient) VALUES (?,?) ON CONFLICT(scene_id) DO UPDATE SET ambient=excluded.ambient').run(sceneId, ambient);
  return campaignId;
}
export function saveLight(db: Database, sceneId: string, input: Omit<SceneLight, 'id'>, id?: string) {
  const campaignId = editable(db, sceneId);
  if (!input || typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80 || ![input.x, input.y, input.brightMeters, input.dimMeters].every(Number.isFinite) || input.x < 0 || input.x > 1 || input.y < 0 || input.y > 1 || input.brightMeters < 0 || input.dimMeters <= 0 || input.dimMeters > 1000 || input.brightMeters > input.dimMeters) throw new Error('invalid_lighting');
  if (input.tokenId && !db.prepare('SELECT id FROM scene_tokens WHERE id=? AND scene_id=?').get(input.tokenId, sceneId)) throw new Error('token_not_found');
  if (id) {
    if (!db.prepare('UPDATE scene_lights SET name=?,token_id=?,x=?,y=?,bright_meters=?,dim_meters=?,enabled=? WHERE id=? AND scene_id=?').run(input.name.trim(), input.tokenId || null, input.x, input.y, input.brightMeters, input.dimMeters, input.enabled ? 1 : 0, id, sceneId).changes) throw new Error('light_not_found');
  } else {
    if (readLighting(db, sceneId).sources.length >= 30) throw new Error('light_limit');
    db.prepare('INSERT INTO scene_lights(id,scene_id,name,token_id,x,y,bright_meters,dim_meters,enabled) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(), sceneId, input.name.trim(), input.tokenId || null, input.x, input.y, input.brightMeters, input.dimMeters, input.enabled ? 1 : 0);
  }
  return campaignId;
}
export function deleteLight(db: Database, sceneId: string, id: string) {
  const campaignId = editable(db, sceneId);
  if (!db.prepare('DELETE FROM scene_lights WHERE id=? AND scene_id=?').run(id, sceneId).changes) throw new Error('light_not_found');
  return campaignId;
}
