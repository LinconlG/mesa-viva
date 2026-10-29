import { randomUUID } from 'node:crypto';
import { listObstacles, movementHitsObstacle } from './obstacles.js';
import { applyPlayerVision, readVision } from './vision.js';
import { readLighting } from './lighting.js';
import type { Database } from './database.js';
import type { LibraryAssetSummary, LibraryCategory, SceneLayers, SceneTokenSummary } from '@mesa-viva/protocol';

export type GridKind = 'square' | 'hex-pointy' | 'hex-flat' | 'none';
export type SceneRecord = { id: string; campaignId: string; name: string; status: 'prepared' | 'active'; gridKind: GridKind; gridSize: number; gridOffsetX: number; gridOffsetY: number; gridColor: string; gridOpacity: number; gridThickness: number; metersPerCell: number; snapEnabled: boolean; imageWidth: number; imageHeight: number; imageName: string | null; imageAssetId: string | null; layers: SceneLayers; tokens: SceneTokenSummary[]; lighting?: NonNullable<import('@mesa-viva/protocol').SceneSummary['lighting']>; vision?: NonNullable<import('@mesa-viva/protocol').SceneSummary['vision']>; obstacles?: import('@mesa-viva/protocol').SceneObstacle[]; createdAt: string; updatedAt: string };
type SceneRow = { id: string; campaign_id: string; name: string; status: 'prepared' | 'active'; grid_kind: GridKind; grid_size: number; grid_offset_x: number; grid_offset_y: number; grid_color: string; grid_opacity: number; grid_thickness: number; meters_per_cell: number; snap_enabled: number; image_width: number; image_height: number; image_name: string | null; image_asset_id: string | null; layers_json: string; created_at: string; updated_at: string };

const now = () => new Date().toISOString();
const defaultLayers: SceneLayers = {
  background: { visible: true, locked: false }, objects: { visible: true, locked: false },
  grid: { visible: true, locked: false }, tokens: { visible: true, locked: false },
  effects: { visible: true, locked: false }, lighting: { visible: true, locked: false },
  privateMarks: { visible: true, locked: false }
};
const layerKeys = Object.keys(defaultLayers) as Array<keyof SceneLayers>;
function normalizeLayers(value: unknown): SceneLayers {
  const source = value && typeof value === 'object' ? value as Partial<SceneLayers> : {};
  return Object.fromEntries(layerKeys.map(key => [key, { visible: source[key]?.visible !== false, locked: source[key]?.locked === true || (key === 'background' && source[key]?.locked !== false) }])) as SceneLayers;
}
function parseLayers(value: string) { try { return normalizeLayers(JSON.parse(value)); } catch { return normalizeLayers(null); } }
const mapScene = (row: SceneRow): SceneRecord => ({ id: row.id, campaignId: row.campaign_id, name: row.name, status: row.status, gridKind: row.grid_kind, gridSize: Number(row.grid_size), gridOffsetX: Number(row.grid_offset_x), gridOffsetY: Number(row.grid_offset_y), gridColor: row.grid_color, gridOpacity: Number(row.grid_opacity), gridThickness: Number(row.grid_thickness), metersPerCell: Number(row.meters_per_cell), snapEnabled: Boolean(row.snap_enabled), imageWidth: Number(row.image_width), imageHeight: Number(row.image_height), imageName: row.image_name, imageAssetId: row.image_asset_id, layers: parseLayers(row.layers_json), tokens: [], createdAt: row.created_at, updatedAt: row.updated_at });
const select = `SELECT id,campaign_id,name,status,grid_kind,grid_size,grid_offset_x,grid_offset_y,grid_color,grid_opacity,grid_thickness,meters_per_cell,snap_enabled,image_width,image_height,image_name,image_asset_id,layers_json,created_at,updated_at FROM scenes`;

type TokenRow = { id: string; scene_id: string; character_id: string | null; controller_id: string | null; asset_id: string | null; name: string; x: number; y: number; footprint: number; visual_size: number; rotation: number; hidden: number; locked: number; grants_vision: number; vision_range_meters: number; darkvision_meters: number; image_name: string | null; asset_mime: string | null };
const tokenSelect = `SELECT t.id,t.scene_id,t.character_id,t.controller_id,t.asset_id,t.name,t.x,t.y,t.footprint,t.visual_size,t.rotation,t.hidden,t.locked,t.grants_vision,t.vision_range_meters,t.darkvision_meters,a.name image_name,a.mime asset_mime FROM scene_tokens t LEFT JOIN campaign_assets a ON a.id=t.asset_id`;
function mapToken(row: TokenRow): SceneTokenSummary { return { id: row.id, sceneId: row.scene_id, characterId: row.character_id, controllerId: row.controller_id, assetId: row.asset_id, name: row.name, x: Number(row.x), y: Number(row.y), footprint: Number(row.footprint), visualSize: Number(row.visual_size), rotation: Number(row.rotation), hidden: Boolean(row.hidden), locked: Boolean(row.locked), grantsVision: Boolean(row.grants_vision), visionRangeMeters: Number(row.vision_range_meters), darkvisionMeters: Number(row.darkvision_meters), imageName: row.image_name, assetMime: row.asset_mime }; }

export function listSceneTokens(db: Database, sceneId: string, options: { visibleOnly?: boolean; controllerId?: string } = {}) {
  let query = `${tokenSelect} WHERE t.scene_id=?`;
  const params: Array<string> = [sceneId];
  if (options.visibleOnly) query += ' AND t.hidden=0';
  if (options.controllerId) { query += ' AND t.controller_id=?'; params.push(options.controllerId); }
  query += ' ORDER BY t.created_at';
  return (db.prepare(query).all(...params) as unknown as TokenRow[]).map(mapToken);
}

export function getScene(db: Database, sceneId: string) {
  const row = db.prepare(`${select} WHERE id=?`).get(sceneId) as unknown as SceneRow | undefined;
  if (!row) throw new Error('scene_not_found');
  const scene = mapScene(row); scene.vision = readVision(db, scene.id); scene.lighting = readLighting(db, scene.id);
  scene.tokens = listSceneTokens(db, sceneId);
  scene.obstacles = listObstacles(db, sceneId);
  return scene;
}

export function listScenes(db: Database, campaignId: string) {
  return (db.prepare(`${select} WHERE campaign_id=? ORDER BY status='active' DESC, created_at`).all(campaignId) as unknown as SceneRow[]).map(row => {
    const scene = mapScene(row); scene.vision = readVision(db, scene.id); scene.lighting = readLighting(db, scene.id); scene.tokens = listSceneTokens(db, scene.id); scene.obstacles = listObstacles(db, scene.id); return scene;
  });
}

export function getActiveScene(db: Database, campaignId: string) {
  const row = db.prepare(`${select} WHERE campaign_id=? AND status='active'`).get(campaignId) as unknown as SceneRow | undefined;
  if (!row) return null;
  const scene = mapScene(row); scene.vision = readVision(db, scene.id); scene.lighting = readLighting(db, scene.id);
  scene.obstacles = listObstacles(db, scene.id);
  return scene;
}

export function getPlayerActiveScene(db: Database, campaignId: string, participantId: string) {
  const scene = getActiveScene(db, campaignId);
  if (!scene) return null;
  scene.tokens = scene.layers.tokens.visible ? listSceneTokens(db, scene.id, { visibleOnly: true }) : [];
  return applyPlayerVision(db, scene, participantId);
}

export function listAssets(db: Database, campaignId: string, options: { search?: string; category?: LibraryCategory } = {}) {
  const search = options.search?.trim() ?? '';
  const category = ['map', 'token', 'portrait', 'illustration'].includes(options.category ?? '') ? options.category : undefined;
  const where = ['campaign_id=?']; const params: Array<string | number> = [campaignId];
  if (category) { where.push('category=?'); params.push(category); }
  if (search) { where.push('(name LIKE ? OR file_name LIKE ?)'); params.push(`%${search}%`, `%${search}%`); }
  return db.prepare(`SELECT id,campaign_id campaignId,name,file_name fileName,mime,category,file_size size,created_at createdAt
    FROM campaign_assets WHERE ${where.join(' AND ')} ORDER BY name COLLATE NOCASE LIMIT 300`).all(...params) as unknown as LibraryAssetSummary[];
}

export function createAsset(db: Database, campaignId: string, input: { name: string; fileName: string; mime: string; category: LibraryCategory; width: number; height: number }, data: Buffer) {
  if (!db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId)) throw new Error('campaign_not_found');
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(input.mime)) throw new Error('invalid_asset_image');
  if (!['map', 'token', 'portrait', 'illustration'].includes(input.category)) throw new Error('invalid_asset_category');
  if (!data.length || data.length > 25 * 1024 * 1024) throw new Error('asset_too_large');
  const width = Math.round(input.width); const height = Math.round(input.height);
  if (width < 1 || height < 1 || width > 8192 || height > 8192) throw new Error('invalid_asset_dimensions');
  const name = input.name.trim().slice(0, 100);
  const fileName = input.fileName.trim().slice(0, 180) || 'imagem';
  if (name.length < 2) throw new Error('invalid_asset_name');
  const id = randomUUID(); const stamp = now();
  db.prepare(`INSERT INTO campaign_assets(id,campaign_id,name,file_name,mime,category,file_size,image_data,image_width,image_height,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, campaignId, name, fileName, input.mime, input.category, data.length, data, width, height, stamp);
  return db.prepare(`SELECT id,campaign_id campaignId,name,file_name fileName,mime,category,file_size size,created_at createdAt FROM campaign_assets WHERE id=?`).get(id) as unknown as LibraryAssetSummary;
}

export function getAssetImage(db: Database, assetId: string) {
  const row = db.prepare('SELECT mime,image_data data FROM campaign_assets WHERE id=?').get(assetId) as { mime: string; data: Uint8Array } | undefined;
  if (!row) throw new Error('asset_not_found');
  return { mime: row.mime, data: Buffer.from(row.data) };
}

export function deleteAsset(db: Database, campaignId: string, assetId: string) {
  const lockedReference = db.prepare(`SELECT 1 FROM scenes WHERE campaign_id=? AND image_asset_id=? AND json_extract(layers_json,'$.background.locked')=1
    UNION ALL SELECT 1 FROM scene_tokens t JOIN scenes s ON s.id=t.scene_id WHERE s.campaign_id=? AND t.asset_id=? AND (t.locked=1 OR json_extract(s.layers_json,'$.tokens.locked')=1) LIMIT 1`)
    .get(campaignId, assetId, campaignId, assetId);
  if (lockedReference) throw new Error('scene_layer_locked');
  db.prepare('UPDATE scenes SET image_asset_id=NULL,image_name=NULL,image_mime=NULL,updated_at=? WHERE campaign_id=? AND image_asset_id=?').run(now(), campaignId, assetId);
  const result = db.prepare('DELETE FROM campaign_assets WHERE id=? AND campaign_id=?').run(assetId, campaignId);
  if (!result.changes) throw new Error('asset_not_found');
}

export function createScene(db: Database, campaignId: string, input: { name: string; gridKind?: GridKind; assetId?: string }) {
  const campaign = db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId);
  if (!campaign) throw new Error('campaign_not_found');
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) throw new Error('invalid_scene_name');
  const gridKind = input.gridKind ?? 'square';
  if (!['square', 'hex-pointy', 'hex-flat', 'none'].includes(gridKind)) throw new Error('invalid_grid_kind');
  let asset: { id: string; name: string; mime: string; image_width: number; image_height: number } | undefined;
  if (input.assetId) {
    asset = db.prepare("SELECT id,name,mime,image_width,image_height FROM campaign_assets WHERE id=? AND campaign_id=? AND category='map'").get(input.assetId, campaignId) as typeof asset;
    if (!asset) throw new Error('asset_not_found');
  }
  const id = randomUUID(); const stamp = now();
  db.prepare(`INSERT INTO scenes(id,campaign_id,name,grid_kind,layers_json,image_name,image_mime,image_width,image_height,image_asset_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, campaignId, name, gridKind, JSON.stringify(defaultLayers), asset?.name ?? null, asset?.mime ?? null, asset?.image_width ?? 1000, asset?.image_height ?? 700, asset?.id ?? null, stamp, stamp);
  return mapScene(db.prepare(`${select} WHERE id=?`).get(id) as unknown as SceneRow);
}

export function deleteScene(db: Database, sceneId: string) {
  const scene = db.prepare(`SELECT s.id,s.campaign_id campaignId,s.status FROM scenes s
    JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL`).get(sceneId) as { id: string; campaignId: string; status: 'prepared' | 'active' } | undefined;
  if (!scene) throw new Error('scene_not_found');
  if (scene.status === 'active') throw new Error('active_scene_delete_denied');
  const result = db.prepare('DELETE FROM scenes WHERE id=?').run(sceneId);
  if (!result.changes) throw new Error('scene_not_found');
  return { campaignId: scene.campaignId };
}

export function updateScene(db: Database, sceneId: string, input: { name: string; gridKind: GridKind; gridSize: number; gridOffsetX?: number; gridOffsetY?: number; gridColor?: string; gridOpacity?: number; gridThickness?: number; metersPerCell: number; snapEnabled: boolean; imageWidth?: number; imageHeight?: number; layers?: SceneLayers }) {
  const current = getScene(db, sceneId);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) throw new Error('invalid_scene_name');
  const gridKind = input.gridKind ?? current.gridKind;
  const gridSize = Number.isFinite(input.gridSize) ? input.gridSize : current.gridSize;
  const metersPerCell = Number.isFinite(input.metersPerCell) ? input.metersPerCell : current.metersPerCell;
  const snapEnabled = input.snapEnabled ?? current.snapEnabled;
  if (!['square', 'hex-pointy', 'hex-flat', 'none'].includes(gridKind)) throw new Error('invalid_grid_kind');
  if (!Number.isInteger(gridSize) || gridSize < 16 || gridSize > 256 || !Number.isFinite(metersPerCell) || metersPerCell <= 0) throw new Error('invalid_scene_scale');
  const gridOffsetX = Number.isFinite(input.gridOffsetX) ? input.gridOffsetX! : current.gridOffsetX;
  const gridOffsetY = Number.isFinite(input.gridOffsetY) ? input.gridOffsetY! : current.gridOffsetY;
  const gridColor = /^#[0-9a-f]{6}$/i.test(input.gridColor ?? '') ? input.gridColor! : current.gridColor;
  const gridOpacity = Number.isFinite(input.gridOpacity) ? Math.max(0, Math.min(1, input.gridOpacity!)) : current.gridOpacity;
  const gridThickness = Number.isFinite(input.gridThickness) ? Math.max(.25, Math.min(8, input.gridThickness!)) : current.gridThickness;
  const nextLayers = normalizeLayers(input.layers ?? current.layers);
  if (current.layers.grid.locked && nextLayers.grid.locked && (current.gridKind !== gridKind || current.gridSize !== gridSize || current.gridOffsetX !== gridOffsetX || current.gridOffsetY !== gridOffsetY || current.gridColor !== gridColor || current.gridOpacity !== gridOpacity || current.gridThickness !== gridThickness || current.metersPerCell !== metersPerCell || current.snapEnabled !== snapEnabled)) throw new Error('scene_layer_locked');
  const imageWidth = Number.isFinite(input.imageWidth) ? Math.max(1, Math.min(8192, Math.round(input.imageWidth!))) : current.imageWidth;
  const imageHeight = Number.isFinite(input.imageHeight) ? Math.max(1, Math.min(8192, Math.round(input.imageHeight!))) : current.imageHeight;
  const gridGeometryChanged = current.gridKind !== gridKind || current.gridSize !== gridSize || current.gridOffsetX !== gridOffsetX || current.gridOffsetY !== gridOffsetY || (!current.snapEnabled && snapEnabled);
  const stamp = now();
  const result = db.prepare(`UPDATE scenes SET name=?,grid_kind=?,grid_size=?,grid_offset_x=?,grid_offset_y=?,grid_color=?,grid_opacity=?,grid_thickness=?,meters_per_cell=?,snap_enabled=?,image_width=?,image_height=?,layers_json=?,updated_at=?
    WHERE id=? AND campaign_id IN (SELECT id FROM campaigns WHERE archived_at IS NULL)`).run(name, gridKind, gridSize, gridOffsetX, gridOffsetY, gridColor, gridOpacity, gridThickness, metersPerCell, snapEnabled ? 1 : 0, imageWidth, imageHeight, JSON.stringify(nextLayers), stamp, sceneId);
  if (!result.changes) throw new Error('scene_not_found');
  if (gridGeometryChanged && snapEnabled && gridKind !== 'none') {
    const nextGrid = sceneAndCampaign(db, sceneId);
    const tokens = db.prepare('SELECT id,x,y FROM scene_tokens WHERE scene_id=?').all(sceneId) as unknown as Array<{ id: string; x: number; y: number }>;
    const updateTokenPosition = db.prepare('UPDATE scene_tokens SET x=?,y=?,updated_at=? WHERE id=?');
    for (const token of tokens) {
      const position = snappedPosition(Number(token.x), Number(token.y), nextGrid);
      updateTokenPosition.run(position.x, position.y, stamp, token.id);
    }
  }
  return getScene(db, sceneId);
}

export function activateScene(db: Database, sceneId: string) {
  const scene = db.prepare(`SELECT scenes.id,scenes.campaign_id campaignId FROM scenes
    JOIN campaigns ON campaigns.id=scenes.campaign_id
    WHERE scenes.id=? AND campaigns.archived_at IS NULL`).get(sceneId) as { id: string; campaignId: string } | undefined;
  if (!scene) throw new Error('scene_not_found');
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE scenes SET status='prepared',updated_at=? WHERE campaign_id=? AND status='active'").run(now(), scene.campaignId);
    db.prepare("UPDATE scenes SET status='active',updated_at=? WHERE id=?").run(now(), sceneId);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return getScene(db, sceneId);
}

export function setSceneImage(db: Database, sceneId: string, image: Buffer, mime: string, name: string, width = 1000, height = 700) {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime)) throw new Error('invalid_scene_image');
  if (!image.length || image.length > 25 * 1024 * 1024) throw new Error('scene_image_too_large');
  const safeName = name.trim().slice(0, 180) || 'mapa';
  const current = getScene(db, sceneId);
  if (current.layers.background.locked) throw new Error('scene_layer_locked');
  const result = db.prepare(`UPDATE scenes SET image_name=?,image_mime=?,image_data=?,image_asset_id=NULL,image_width=?,image_height=?,updated_at=?
    WHERE id=? AND campaign_id IN (SELECT id FROM campaigns WHERE archived_at IS NULL)`).run(safeName, mime, image, Math.max(1, Math.min(8192, Math.round(width))), Math.max(1, Math.min(8192, Math.round(height))), now(), sceneId);
  if (!result.changes) throw new Error('scene_not_found');
  return getScene(db, sceneId);
}

export function setSceneImageAsset(db: Database, sceneId: string, assetId: string) {
  const scene = getScene(db, sceneId);
  if (scene.layers.background.locked) throw new Error('scene_layer_locked');
  const asset = db.prepare("SELECT id,campaign_id campaignId,name,mime,image_width width,image_height height FROM campaign_assets WHERE id=? AND category='map'").get(assetId) as { id: string; campaignId: string; name: string; mime: string; width: number; height: number } | undefined;
  if (!asset || asset.campaignId !== scene.campaignId) throw new Error('asset_not_found');
  const result = db.prepare(`UPDATE scenes SET image_name=?,image_mime=?,image_data=NULL,image_asset_id=?,image_width=?,image_height=?,updated_at=?
    WHERE id=? AND campaign_id IN (SELECT id FROM campaigns WHERE archived_at IS NULL)`).run(asset.name, asset.mime, asset.id, asset.width, asset.height, now(), sceneId);
  if (!result.changes) throw new Error('scene_not_found');
  return getScene(db, sceneId);
}

export function getSceneImage(db: Database, sceneId: string) {
  const row = db.prepare(`SELECT COALESCE(s.image_mime,a.mime) mime,COALESCE(s.image_data,a.image_data) data
    FROM scenes s LEFT JOIN campaign_assets a ON a.id=s.image_asset_id WHERE s.id=?`).get(sceneId) as { mime: string | null; data: Uint8Array | null } | undefined;
  if (!row) throw new Error('scene_not_found');
  if (!row.data || !row.mime) throw new Error('scene_image_not_found');
  return { mime: row.mime, data: Buffer.from(row.data) };
}

function sceneAndCampaign(db: Database, sceneId: string) {
  const row = db.prepare(`SELECT s.id sceneId,s.campaign_id campaignId,s.status,s.grid_kind gridKind,s.grid_size gridSize,
    s.grid_offset_x offsetX,s.grid_offset_y offsetY,s.image_width imageWidth,s.image_height imageHeight,s.snap_enabled snapEnabled,s.layers_json layersJson
    FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL`).get(sceneId) as { sceneId: string; campaignId: string; status: string; gridKind: GridKind; gridSize: number; offsetX: number; offsetY: number; imageWidth: number; imageHeight: number; snapEnabled: number; layersJson: string } | undefined;
  if (!row) throw new Error('scene_not_found');
  return { ...row, layers: parseLayers(row.layersJson) };
}

export function createSceneToken(db: Database, sceneId: string, input: { name?: string; characterId?: string | null; controllerId?: string | null; assetId?: string | null; footprint?: number; visualSize?: number }) {
  const scene = sceneAndCampaign(db, sceneId);
  if (scene.layers.tokens.locked) throw new Error('scene_layer_locked');
  const character = input.characterId ? db.prepare('SELECT id,campaign_id campaignId,participant_id participantId,name,portrait_asset_id portraitAssetId,character_kind kind,npc_template_id templateId FROM characters WHERE id=?').get(input.characterId) as { id: string; campaignId: string; participantId: string | null; name: string; portraitAssetId: string | null; kind: string; templateId: string | null } | undefined : undefined;
  if (input.characterId && (!character || character.campaignId !== scene.campaignId)) throw new Error('character_not_found');
  const name = (input.name?.trim() || character?.name || '').slice(0, 80);
  if (name.length < 2) throw new Error('invalid_token_name');
  const controllerId = input.controllerId === undefined ? character?.participantId ?? null : input.controllerId;
  if (controllerId && !db.prepare('SELECT id FROM participants WHERE id=? AND campaign_id=? AND access_revoked_at IS NULL').get(controllerId, scene.campaignId)) throw new Error('participant_not_found');
  if (input.assetId && !db.prepare("SELECT id FROM campaign_assets WHERE id=? AND campaign_id=? AND category IN ('token','portrait')").get(input.assetId, scene.campaignId)) throw new Error('asset_not_found');
  const footprint = input.footprint ?? 1; const visualSize = input.visualSize ?? 1;
  if (!Number.isInteger(footprint) || footprint < 1 || footprint > 20 || !Number.isFinite(visualSize) || visualSize < .25 || visualSize > 6) throw new Error('invalid_token_size');
  const id = randomUUID(); const stamp = now();
  try {
    db.prepare(`INSERT INTO scene_tokens(id,scene_id,character_id,controller_id,asset_id,name,footprint,visual_size,grants_vision,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id, sceneId, character?.id ?? null, controllerId, input.assetId ?? character?.portraitAssetId ?? null, name, footprint, visualSize, character?.kind === 'character' && !character.templateId && controllerId ? 1 : 0, stamp, stamp);
  } catch (error) { if (String(error).includes('UNIQUE')) throw new Error('character_token_exists'); throw error; }
  return listSceneTokens(db, sceneId).find(token => token.id === id)!;
}

export function updateSceneToken(db: Database, tokenId: string, input: { name: string; controllerId: string | null; assetId: string | null; footprint: number; visualSize: number; rotation: number; hidden: boolean; locked: boolean }) {
  const existing = db.prepare(`${tokenSelect} WHERE t.id=?`).get(tokenId) as unknown as TokenRow | undefined;
  if (!existing) throw new Error('token_not_found');
  const scene = sceneAndCampaign(db, existing.scene_id);
  if (scene.layers.tokens.locked) throw new Error('scene_layer_locked');
  if (existing.locked && (existing.name !== input.name || existing.controller_id !== input.controllerId || existing.asset_id !== input.assetId || existing.footprint !== input.footprint || existing.visual_size !== input.visualSize || existing.rotation !== input.rotation || Boolean(existing.hidden) !== input.hidden)) throw new Error('token_locked');
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) throw new Error('invalid_token_name');
  if (!Number.isInteger(input.footprint) || input.footprint < 1 || input.footprint > 20 || !Number.isFinite(input.visualSize) || input.visualSize < .25 || input.visualSize > 6 || !Number.isFinite(input.rotation)) throw new Error('invalid_token_size');
  if (input.controllerId && !db.prepare('SELECT id FROM participants WHERE id=? AND campaign_id=? AND access_revoked_at IS NULL').get(input.controllerId, scene.campaignId)) throw new Error('participant_not_found');
  if (input.assetId && !db.prepare("SELECT id FROM campaign_assets WHERE id=? AND campaign_id=? AND category IN ('token','portrait')").get(input.assetId, scene.campaignId)) throw new Error('asset_not_found');
  db.prepare('UPDATE scene_tokens SET name=?,controller_id=?,asset_id=?,footprint=?,visual_size=?,rotation=?,hidden=?,locked=?,updated_at=? WHERE id=?').run(name, input.controllerId, input.assetId, input.footprint, input.visualSize, input.rotation, input.hidden ? 1 : 0, input.locked ? 1 : 0, now(), tokenId);
  return listSceneTokens(db, existing.scene_id).find(token => token.id === tokenId)!;
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
function snappedPosition(x: number, y: number, row: ReturnType<typeof sceneAndCampaign>) {
  if (!row.snapEnabled || row.gridKind === 'none') return { x: clamp01(x), y: clamp01(y) };
  const px = x * row.imageWidth - row.offsetX; const py = y * row.imageHeight - row.offsetY; const s = row.gridSize;
  let sx: number; let sy: number;
  if (row.gridKind === 'square') {
    sx = Math.round(px / s - .5) * s + s / 2;
    sy = Math.round(py / s - .5) * s + s / 2;
  } else {
    const root3 = Math.sqrt(3);
    let q: number; let r: number;
    const radius = s / 2;
    const originX = row.gridKind === 'hex-pointy' ? root3 * radius / 2 : radius;
    const originY = row.gridKind === 'hex-pointy' ? radius : root3 * radius / 2;
    const localX = px - originX; const localY = py - originY;
    if (row.gridKind === 'hex-pointy') { q = root3 / 3 * localX / radius - localY / (3 * radius); r = 2 / 3 * localY / radius; }
    else { q = 2 / 3 * localX / radius; r = -localX / (3 * radius) + root3 / 3 * localY / radius; }
    let cx = q; let cz = r; let cy = -cx - cz;
    let rx = Math.round(cx); let ry = Math.round(cy); let rz = Math.round(cz);
    const dx = Math.abs(rx - cx); const dy = Math.abs(ry - cy); const dz = Math.abs(rz - cz);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy > dz) ry = -rx - rz; else rz = -rx - ry;
    q = rx; r = rz;
    if (row.gridKind === 'hex-pointy') { sx = originX + radius * root3 * (q + r / 2); sy = originY + radius * 1.5 * r; }
    else { sx = originX + radius * 1.5 * q; sy = originY + radius * root3 * (r + q / 2); }
  }
  return { x: clamp01((sx + row.offsetX) / row.imageWidth), y: clamp01((sy + row.offsetY) / row.imageHeight) };
}

export function validatePlayerTokenPath(db: Database, tokenId: string, participantId: string, points: Array<{ x: number; y: number }>, asMaster = false) {
  const token = db.prepare('SELECT id,scene_id sceneId,controller_id controllerId,hidden,locked,x,y,footprint FROM scene_tokens WHERE id=?').get(tokenId) as { id: string; sceneId: string; controllerId: string | null; hidden: number; locked: number; x: number; y: number; footprint: number } | undefined;
  if (!token) throw new Error('token_not_found');
  const scene = sceneAndCampaign(db, token.sceneId);
  if (scene.layers.tokens.locked) throw new Error('scene_layer_locked');
  if (!asMaster && !scene.layers.tokens.visible) throw new Error('movement_unavailable');
  const campaign = db.prepare('SELECT room_open roomOpen FROM campaigns WHERE id=?').get(scene.campaignId) as { roomOpen: number };
  if (scene.status !== 'active' || (!asMaster && !campaign.roomOpen)) throw new Error('movement_unavailable');
  if (!asMaster && token.controllerId !== participantId) throw new Error('token_control_denied');
  if ((!asMaster && token.hidden) || token.locked) throw new Error('token_locked');
  const radius = (scene.gridKind === 'none' ? 48 : scene.gridSize) * token.footprint / 2;
  let previous = { x: token.x, y: token.y };
  const positions: Array<{ x: number; y: number }> = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new Error('invalid_token_position');
    const position = snappedPosition(clamp01(point.x), clamp01(point.y), scene);
    if (position.x === previous.x && position.y === previous.y) continue;
    if (movementHitsObstacle(db, token.sceneId, previous, position, scene.imageWidth, scene.imageHeight, radius)) throw new Error('movement_blocked');
    positions.push(position); previous = position;
  }
  return { sceneId: token.sceneId, positions, position: previous };
}

export function moveSceneToken(db: Database, tokenId: string, participantId: string, x: number, y: number) {
  const { position, sceneId } = validatePlayerTokenPath(db, tokenId, participantId, [{ x, y }]);
  db.prepare('UPDATE scene_tokens SET x=?,y=?,updated_at=? WHERE id=?').run(position.x, position.y, now(), tokenId);
  return listSceneTokens(db, sceneId).find(item => item.id === tokenId)!;
}

export function moveSceneTokenAsMaster(db: Database, tokenId: string, x: number, y: number) {
  const token = db.prepare('SELECT id,scene_id sceneId,locked FROM scene_tokens WHERE id=?').get(tokenId) as { id: string; sceneId: string; locked: number } | undefined;
  if (!token) throw new Error('token_not_found');
  const scene = sceneAndCampaign(db, token.sceneId);
  if (scene.layers.tokens.locked) throw new Error('scene_layer_locked');
  if (token.locked) throw new Error('token_locked');
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('invalid_token_position');
  const position = snappedPosition(clamp01(x), clamp01(y), scene);
  db.prepare('UPDATE scene_tokens SET x=?,y=?,updated_at=? WHERE id=?').run(position.x, position.y, now(), tokenId);
  return listSceneTokens(db, token.sceneId).find(item => item.id === tokenId)!;
}

export function deleteSceneToken(db: Database, tokenId: string) {
  const token = db.prepare('SELECT scene_id sceneId FROM scene_tokens WHERE id=?').get(tokenId) as { sceneId: string } | undefined;
  if (!token) throw new Error('token_not_found');
  if (sceneAndCampaign(db, token.sceneId).layers.tokens.locked) throw new Error('scene_layer_locked');
  const result = db.prepare('DELETE FROM scene_tokens WHERE id=?').run(tokenId);
  if (!result.changes) throw new Error('token_not_found');
}

export function getAssetTokenImage(db: Database, assetId: string) { return getAssetImage(db, assetId); }
