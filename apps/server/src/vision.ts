import type { SceneSummary, SceneTokenSummary } from '@mesa-viva/protocol';
import type { Database } from './database.js';
import { listObstacles } from './obstacles.js';
import { rememberExploration } from './exploration.js';
import { fogPointVisible, listFogRegions } from './manualFog.js';
import { readLighting } from './lighting.js';
import { pointVisible, visibilityPolygon } from './visibilityGeometry.js';
type Point = { x: number; y: number };
export function authorizedObserver(db: Database, scene: SceneSummary, participantId: string) {
  const observers = scene.tokens.filter(token => token.controllerId === participantId && token.grantsVision && !token.hidden);
  const chosen = db.prepare('SELECT token_id tokenId FROM scene_observers WHERE scene_id=? AND participant_id=?').get(scene.id, participantId) as { tokenId: string } | undefined;
  const principals = new Set((db.prepare("SELECT id FROM characters WHERE campaign_id=? AND character_kind='character' AND npc_template_id IS NULL").all(scene.campaignId) as { id: string }[]).map(row => row.id));
  return { observers, observer: observers.find(token => token.id === chosen?.tokenId) ?? observers.find(token => token.characterId && principals.has(token.characterId)) ?? observers[0] };
}
export function readVision(db: Database, sceneId: string) {
  const row = db.prepare('SELECT enabled,memory_enabled memoryEnabled,manual_enabled manualEnabled FROM scene_vision WHERE scene_id=?').get(sceneId) as { enabled: number; memoryEnabled: number; manualEnabled: number } | undefined;
  return { enabled: Boolean(row?.enabled), memoryEnabled: Boolean(row?.memoryEnabled), manualEnabled: Boolean(row?.manualEnabled), regions: listFogRegions(db, sceneId) };
}
function editableScene(db: Database, sceneId: string) {
  const row = db.prepare('SELECT s.campaign_id campaignId,s.layers_json layers FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL').get(sceneId) as { campaignId: string; layers: string } | undefined;
  if (!row) throw new Error('scene_not_found');
  if (JSON.parse(row.layers).lighting?.locked) throw new Error('scene_layer_locked');
  return row;
}
export function setVision(db: Database, sceneId: string, enabled: boolean, memoryEnabled?: boolean, manualEnabled?: boolean) {
  const scene = editableScene(db, sceneId);
  const current = readVision(db, sceneId);
  const memory = memoryEnabled ?? current.memoryEnabled; const manual = manualEnabled ?? current.manualEnabled;
  db.prepare('INSERT INTO scene_vision(scene_id,enabled,memory_enabled,manual_enabled) VALUES (?,?,?,?) ON CONFLICT(scene_id) DO UPDATE SET enabled=excluded.enabled,memory_enabled=excluded.memory_enabled,manual_enabled=excluded.manual_enabled').run(sceneId, enabled ? 1 : 0, memory ? 1 : 0, manual ? 1 : 0);
  return scene.campaignId;
}
export function resetExploration(db: Database, sceneId: string, tokenId?: string) {
  const scene = editableScene(db, sceneId);
  if (tokenId && !db.prepare('SELECT id FROM scene_tokens WHERE id=? AND scene_id=?').get(tokenId, sceneId)) throw new Error('token_not_found');
  if (tokenId) db.prepare('DELETE FROM scene_exploration WHERE scene_id=? AND token_id=?').run(sceneId, tokenId);
  else db.prepare('DELETE FROM scene_exploration WHERE scene_id=?').run(sceneId);
  return scene.campaignId;
}
export function setTokenVision(db: Database, tokenId: string, grantsVision: boolean, rangeMeters: number, darkvisionMeters?: number) {
  const token = db.prepare('SELECT scene_id sceneId,darkvision_meters darkvisionMeters FROM scene_tokens WHERE id=?').get(tokenId) as { sceneId: string; darkvisionMeters: number } | undefined;
  if (!token) throw new Error('token_not_found');
  const scene = editableScene(db, token.sceneId);
  if (!Number.isFinite(rangeMeters) || rangeMeters <= 0 || rangeMeters > 1000) throw new Error('invalid_vision_range');
  const darkvision = darkvisionMeters ?? token.darkvisionMeters;
  if (!Number.isFinite(darkvision) || darkvision < 0 || darkvision > 1000) throw new Error('invalid_vision_range');
  db.prepare('UPDATE scene_tokens SET grants_vision=?,vision_range_meters=?,darkvision_meters=? WHERE id=?').run(grantsVision ? 1 : 0, rangeMeters, darkvision, tokenId);
  return { sceneId: token.sceneId, campaignId: scene.campaignId };
}
export function chooseObserver(db: Database, sceneId: string, participantId: string, tokenId: string) {
  const token = db.prepare('SELECT id FROM scene_tokens WHERE id=? AND scene_id=? AND controller_id=? AND hidden=0 AND grants_vision=1').get(tokenId, sceneId, participantId);
  if (!token) throw new Error('observer_not_allowed');
  db.prepare('INSERT INTO scene_observers(scene_id,participant_id,token_id) VALUES (?,?,?) ON CONFLICT(scene_id,participant_id) DO UPDATE SET token_id=excluded.token_id').run(sceneId, participantId, tokenId);
}
export function applyPlayerVision(db: Database, scene: SceneSummary, participantId: string, options: { persistExploration?: boolean; observerTokenId?: string; tokenPerspectiveId?: string } = {}) {
  const selection = options.tokenPerspectiveId ? null : authorizedObserver(db, scene, participantId);
  const observers = selection ? selection.observers : scene.tokens.filter(token => token.id === options.tokenPerspectiveId);
  if (options.tokenPerspectiveId && !observers.length) throw new Error('observer_not_allowed');
  if (options.observerTokenId && !observers.some(token => token.id === options.observerTokenId)) throw new Error('observer_not_allowed');
  const observer = options.observerTokenId ? observers.find(token => token.id === options.observerTokenId) : selection?.observer ?? observers[0];
  const savedVision = readVision(db, scene.id);
  const { enabled, memoryEnabled, manualEnabled, regions } = options.tokenPerspectiveId ? { enabled: true, memoryEnabled: false, manualEnabled: false, regions: [] } : savedVision;
  const lighting = readLighting(db, scene.id);
  delete scene.lighting;
  scene.vision = { enabled, memoryEnabled, manualEnabled, regions, observers: observers.map(token => ({ id: token.id, name: token.name })), observerTokenId: observer?.id ?? null, rangeMeters: observer?.visionRangeMeters ?? 18 };
  scene.obstacles = [];
  if (!enabled && !manualEnabled) return scene;
  if (!enabled || !observer) {
    scene.tokens = manualEnabled ? scene.tokens.filter(token => fogPointVisible(token, regions, false)) : [];
    scene.vision.polygon = [];
    return scene;
  }
  const pixel = (point: Point) => ({ x: point.x * scene.imageWidth, y: point.y * scene.imageHeight });
  const origin = pixel(observer);
  const pixelsPerCell = scene.gridKind === 'hex-flat' || scene.gridKind === 'hex-pointy' ? scene.gridSize * Math.sqrt(3) / 2 : scene.gridSize;
  const unit = pixelsPerCell / scene.metersPerCell;
  const radius = (observer.visionRangeMeters ?? 18) * unit;
  const darkRadius = Math.min(radius, (observer.darkvisionMeters ?? 0) * unit);
  const walls = listObstacles(db, scene.id).filter(wall => wall.kind === 'wall' || (wall.kind === 'door' && !wall.open)).map(wall => ({ a: pixel(wall.a), b: pixel(wall.b) }));
  const polygon = (point: Point, range: number) => visibilityPolygon(point, range, walls, scene.imageWidth, scene.imageHeight);
  const lights = lighting.sources.filter(source => source.enabled).map(source => ({ origin: pixel(source), bright: source.brightMeters * unit, dim: source.dimMeters * unit }));
  scene.vision.polygon = polygon(origin, radius);
  scene.vision.illumination = { ambient: lighting.ambient, bright: lights.filter(light => light.bright > 0).map(light => polygon(light.origin, light.bright)), dim: lights.map(light => polygon(light.origin, light.dim)), darkvision: polygon(origin, darkRadius) };
  function naturalLight(point: Point) {
    if (lighting.ambient === 'bright') return 2;
    let level = lighting.ambient === 'dim' ? 1 : 0;
    for (const light of lights) {
      if (!pointVisible(light.origin, point, light.dim, walls)) continue;
      if (Math.hypot(point.x - light.origin.x, point.y - light.origin.y) <= light.bright) return 2;
      level = 1;
    }
    return level;
  }
  function dynamicVisible(point: Point) {
    if (!pointVisible(origin, point, radius, walls)) return false;
    return naturalLight(point) > 0 || (darkRadius > 0 && pointVisible(origin, point, darkRadius, walls));
  }
  scene.tokens = scene.tokens.filter(token => {
    const base = dynamicVisible(pixel(token));
    return manualEnabled ? fogPointVisible(token, regions, base) : base;
  }).map(token => ({ ...token, monochrome: naturalLight(pixel(token)) === 0 && !(manualEnabled && fogPointVisible(token, regions, false)) }));
  if (memoryEnabled) {
    const visiblePoint = (point: Point) => {
      const base = dynamicVisible(point);
      return manualEnabled ? fogPointVisible({ x: point.x / scene.imageWidth, y: point.y / scene.imageHeight }, regions, base) : base;
    };
    scene.vision.explored = rememberExploration(db, scene, observer.id, origin, radius, visiblePoint, options.persistExploration !== false);
  }
  return scene;
}
