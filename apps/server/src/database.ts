import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Database = DatabaseSync;

export function openDatabase(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (1, datetime('now'));
    CREATE TABLE IF NOT EXISTS system_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
    INSERT OR IGNORE INTO system_state(key,value,updated_at) VALUES ('state_revision','0',datetime('now'));

    CREATE TABLE IF NOT EXISTS admin_credentials (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      invite_code TEXT NOT NULL UNIQUE,
      room_open INTEGER NOT NULL DEFAULT 0 CHECK (room_open IN (0, 1)),
      archived_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      character_name TEXT,
      access_revoked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS join_requests (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
      participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
      claim_hash TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      claimed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS browser_sessions (
      id TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS characters (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      sheet_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scenes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'active')),
      grid_kind TEXT NOT NULL DEFAULT 'square' CHECK (grid_kind IN ('square', 'hex-pointy', 'hex-flat', 'none')),
      grid_size INTEGER NOT NULL DEFAULT 48 CHECK (grid_size BETWEEN 16 AND 256),
      grid_offset_x REAL NOT NULL DEFAULT 0,
      grid_offset_y REAL NOT NULL DEFAULT 0,
      grid_color TEXT NOT NULL DEFAULT '#d8c484',
      grid_opacity REAL NOT NULL DEFAULT 0.48 CHECK (grid_opacity BETWEEN 0 AND 1),
      grid_thickness REAL NOT NULL DEFAULT 1 CHECK (grid_thickness BETWEEN 0.25 AND 8),
      image_width INTEGER NOT NULL DEFAULT 1000,
      image_height INTEGER NOT NULL DEFAULT 700,
      meters_per_cell REAL NOT NULL DEFAULT 1.5 CHECK (meters_per_cell > 0),
      snap_enabled INTEGER NOT NULL DEFAULT 1 CHECK (snap_enabled IN (0, 1)),
      image_name TEXT,
      image_mime TEXT,
      image_data BLOB,
      image_asset_id TEXT REFERENCES campaign_assets(id) ON DELETE SET NULL,
      layers_json TEXT NOT NULL DEFAULT '{"background":{"visible":true,"locked":true},"objects":{"visible":true,"locked":false},"grid":{"visible":true,"locked":false},"tokens":{"visible":true,"locked":false},"effects":{"visible":true,"locked":false},"lighting":{"visible":true,"locked":false},"privateMarks":{"visible":true,"locked":false}}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaign_assets (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('map','token','portrait','illustration')),
      file_size INTEGER NOT NULL,
      image_data BLOB NOT NULL,
      image_width INTEGER NOT NULL DEFAULT 0,
      image_height INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS campaign_assets_search_idx ON campaign_assets(campaign_id,category,name COLLATE NOCASE);

    CREATE TABLE IF NOT EXISTS scene_tokens (
      id TEXT PRIMARY KEY,
      scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
      character_id TEXT REFERENCES characters(id) ON DELETE SET NULL,
      controller_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
      asset_id TEXT REFERENCES campaign_assets(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      x REAL NOT NULL DEFAULT 0.5 CHECK (x BETWEEN 0 AND 1),
      y REAL NOT NULL DEFAULT 0.5 CHECK (y BETWEEN 0 AND 1),
      footprint INTEGER NOT NULL DEFAULT 1 CHECK (footprint BETWEEN 1 AND 20),
      visual_size REAL NOT NULL DEFAULT 1 CHECK (visual_size BETWEEN 0.25 AND 6),
      rotation REAL NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0,1)),
      locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0,1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(scene_id,character_id)
    );
    CREATE INDEX IF NOT EXISTS scene_tokens_scene_idx ON scene_tokens(scene_id);

    CREATE INDEX IF NOT EXISTS participants_campaign_idx ON participants(campaign_id);
    CREATE INDEX IF NOT EXISTS characters_campaign_idx ON characters(campaign_id);
    CREATE INDEX IF NOT EXISTS characters_participant_idx ON characters(participant_id);
    CREATE INDEX IF NOT EXISTS scenes_campaign_idx ON scenes(campaign_id);
    CREATE UNIQUE INDEX IF NOT EXISTS scenes_one_active_idx ON scenes(campaign_id) WHERE status='active';
    CREATE INDEX IF NOT EXISTS join_requests_campaign_status_idx ON join_requests(campaign_id, status);
    CREATE INDEX IF NOT EXISTS browser_sessions_token_idx ON browser_sessions(token_hash);
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (2, datetime('now'));
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (3, datetime('now'));
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (4, datetime('now'));`);
  db.exec(`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (5, datetime('now'));`);
  const joinColumns = db.prepare('PRAGMA table_info(join_requests)').all() as unknown as Array<{ name: string }>;
  if (!joinColumns.some(column => column.name === 'claim_hash')) db.exec('ALTER TABLE join_requests ADD COLUMN claim_hash TEXT');
  if (!joinColumns.some(column => column.name === 'claimed_at')) db.exec('ALTER TABLE join_requests ADD COLUMN claimed_at TEXT');
  const sceneColumns = db.prepare('PRAGMA table_info(scenes)').all() as unknown as Array<{ name: string }>;
  if (!sceneColumns.some(column => column.name === 'image_name')) db.exec('ALTER TABLE scenes ADD COLUMN image_name TEXT');
  if (!sceneColumns.some(column => column.name === 'image_mime')) db.exec('ALTER TABLE scenes ADD COLUMN image_mime TEXT');
  if (!sceneColumns.some(column => column.name === 'image_data')) db.exec('ALTER TABLE scenes ADD COLUMN image_data BLOB');
  if (!sceneColumns.some(column => column.name === 'layers_json')) db.exec(`ALTER TABLE scenes ADD COLUMN layers_json TEXT NOT NULL DEFAULT '{"background":{"visible":true,"locked":true},"objects":{"visible":true,"locked":false},"grid":{"visible":true,"locked":false},"tokens":{"visible":true,"locked":false},"effects":{"visible":true,"locked":false},"lighting":{"visible":true,"locked":false},"privateMarks":{"visible":true,"locked":false}}'`);
  const addSceneColumn = (column: string, definition: string) => { if (!sceneColumns.some(item => item.name === column)) db.exec(`ALTER TABLE scenes ADD COLUMN ${column} ${definition}`); };
  addSceneColumn('grid_offset_x', 'REAL NOT NULL DEFAULT 0');
  addSceneColumn('grid_offset_y', 'REAL NOT NULL DEFAULT 0');
  addSceneColumn('grid_color', "TEXT NOT NULL DEFAULT '#d8c484'");
  addSceneColumn('grid_opacity', 'REAL NOT NULL DEFAULT 0.48');
  addSceneColumn('grid_thickness', 'REAL NOT NULL DEFAULT 1');
  addSceneColumn('image_width', 'INTEGER NOT NULL DEFAULT 1000');
  addSceneColumn('image_height', 'INTEGER NOT NULL DEFAULT 700');
  addSceneColumn('image_asset_id', 'TEXT REFERENCES campaign_assets(id) ON DELETE SET NULL');
  const characterColumns = db.prepare('PRAGMA table_info(characters)').all() as unknown as Array<{ name: string }>;
  if (!characterColumns.some(column => column.name === 'sheet_json')) db.exec("ALTER TABLE characters ADD COLUMN sheet_json TEXT NOT NULL DEFAULT '{}'");
  db.exec(`CREATE TABLE IF NOT EXISTS npc_templates (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    sheet_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS npc_templates_campaign_idx ON npc_templates(campaign_id);`);
  if (!characterColumns.some(column => column.name === 'npc_template_id')) db.exec('ALTER TABLE characters ADD COLUMN npc_template_id TEXT REFERENCES npc_templates(id) ON DELETE SET NULL');
  if (!characterColumns.some(column => column.name === 'character_kind')) db.exec("ALTER TABLE characters ADD COLUMN character_kind TEXT NOT NULL DEFAULT 'character'");
  if (!characterColumns.some(column => column.name === 'parent_character_id')) db.exec('ALTER TABLE characters ADD COLUMN parent_character_id TEXT REFERENCES characters(id) ON DELETE SET NULL');
  if (!characterColumns.some(column => column.name === 'portrait_asset_id')) db.exec('ALTER TABLE characters ADD COLUMN portrait_asset_id TEXT REFERENCES campaign_assets(id) ON DELETE SET NULL');
  db.exec(`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (8, datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS scene_obstacles (
    id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('wall','door','window')),
    ax REAL NOT NULL, ay REAL NOT NULL, bx REAL NOT NULL, by REAL NOT NULL,
    is_open INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS scene_obstacles_scene_idx ON scene_obstacles(scene_id);
  INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (9, datetime('now'));`);
  const tokenColumns = db.prepare('PRAGMA table_info(scene_tokens)').all() as unknown as Array<{ name: string }>;
  if (!tokenColumns.some(column => column.name === 'grants_vision')) {
    db.exec(`ALTER TABLE scene_tokens ADD COLUMN grants_vision INTEGER NOT NULL DEFAULT 0;
      UPDATE scene_tokens SET grants_vision=1 WHERE controller_id IS NOT NULL AND character_id IN (SELECT id FROM characters WHERE character_kind='character' AND npc_template_id IS NULL);`);
  }
  if (!tokenColumns.some(column => column.name === 'vision_range_meters')) db.exec('ALTER TABLE scene_tokens ADD COLUMN vision_range_meters REAL NOT NULL DEFAULT 18');
  db.exec(`CREATE TABLE IF NOT EXISTS scene_vision (scene_id TEXT PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,enabled INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS scene_observers (scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,token_id TEXT NOT NULL REFERENCES scene_tokens(id) ON DELETE CASCADE,PRIMARY KEY(scene_id,participant_id));
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (10, datetime('now'));`);
  const visionColumns = db.prepare('PRAGMA table_info(scene_vision)').all() as unknown as Array<{ name: string }>;
  if (!visionColumns.some(column => column.name === 'memory_enabled')) db.exec('ALTER TABLE scene_vision ADD COLUMN memory_enabled INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS scene_exploration (
    scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    token_id TEXT NOT NULL REFERENCES scene_tokens(id) ON DELETE CASCADE,
    map_key TEXT NOT NULL,
    explored BLOB NOT NULL,
    PRIMARY KEY(scene_id,token_id)
  );
  INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (11, datetime('now'));`);
  if (!visionColumns.some(column => column.name === 'manual_enabled')) db.exec('ALTER TABLE scene_vision ADD COLUMN manual_enabled INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS scene_fog_regions (
    id TEXT PRIMARY KEY,scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK(mode IN ('reveal','hide')),ax REAL NOT NULL,ay REAL NOT NULL,bx REAL NOT NULL,by REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS scene_fog_regions_scene_idx ON scene_fog_regions(scene_id);
  INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (12, datetime('now'));`);
  if (!tokenColumns.some(column => column.name === 'darkvision_meters')) db.exec('ALTER TABLE scene_tokens ADD COLUMN darkvision_meters REAL NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS scene_lighting (scene_id TEXT PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,ambient TEXT NOT NULL DEFAULT 'bright');
    CREATE TABLE IF NOT EXISTS scene_lights (
      id TEXT PRIMARY KEY,scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
      name TEXT NOT NULL,token_id TEXT REFERENCES scene_tokens(id) ON DELETE CASCADE,
      x REAL NOT NULL,y REAL NOT NULL,bright_meters REAL NOT NULL,dim_meters REAL NOT NULL,enabled INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS scene_lights_scene_idx ON scene_lights(scene_id);
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (13, datetime('now'));`);
  db.exec(`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (7, datetime('now'));`);
  db.exec(`INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (6, datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS dice_rolls (
    id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    actor_key TEXT NOT NULL,command_id TEXT NOT NULL,request_json TEXT NOT NULL,
    author_id TEXT,visibility TEXT NOT NULL,roll_json TEXT NOT NULL,created_at TEXT NOT NULL,
    UNIQUE(campaign_id,actor_key,command_id)
  );
  CREATE INDEX IF NOT EXISTS dice_rolls_campaign_idx ON dice_rolls(campaign_id,created_at);
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (14,datetime('now'));`);
  const diceColumns = db.prepare('PRAGMA table_info(dice_rolls)').all() as { name: string }[];
  if (!diceColumns.some(column => column.name === 'recipient_id')) {
    db.exec(`ALTER TABLE dice_rolls ADD COLUMN recipient_id TEXT;
      UPDATE dice_rolls SET recipient_id=author_id WHERE visibility='private';`);
  }
  db.exec("INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (15,datetime('now'))");
  db.exec(`CREATE TABLE IF NOT EXISTS scene_combat (
    scene_id TEXT PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,state_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS combat_commands (
    scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,command_id TEXT NOT NULL,
    request_json TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(scene_id,command_id)
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (16,datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS token_move_commands (
    command_id TEXT PRIMARY KEY,participant_id TEXT NOT NULL,token_id TEXT NOT NULL,
    scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,request_json TEXT NOT NULL,
    distance REAL NOT NULL,cost REAL NOT NULL,turn_key TEXT NOT NULL,
    from_x REAL NOT NULL,from_y REAL NOT NULL,to_x REAL NOT NULL,to_y REAL NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (17,datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS combat_vitals (
    entity_key TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    character_id TEXT REFERENCES characters(id) ON DELETE CASCADE,token_id TEXT REFERENCES scene_tokens(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL DEFAULT 0,status_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS combat_vitals_history (
    id TEXT PRIMARY KEY,entity_key TEXT NOT NULL REFERENCES combat_vitals(entity_key) ON DELETE CASCADE,
    scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,before_json TEXT NOT NULL,after_json TEXT NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (18,datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS scene_table_areas (
    scene_id TEXT PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,areas_json TEXT NOT NULL
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (19,datetime('now'));`);
  // Retired feature: retain this migration and existing records, without exposing notebook routes.
  db.exec(`CREATE TABLE IF NOT EXISTS notebook_entries (
    id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    owner_key TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('journal','note')),
    title TEXT NOT NULL,session_label TEXT NOT NULL DEFAULT '',text TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL CHECK(visibility IN ('private','public')),archived INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS notebook_campaign_idx ON notebook_entries(campaign_id,owner_key,updated_at);
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (20,datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS sound_assets (
    id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    name TEXT NOT NULL,kind TEXT NOT NULL,mime TEXT NOT NULL,duration REAL NOT NULL,
    bytes INTEGER NOT NULL,file BLOB NOT NULL,created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sound_assets_campaign_idx ON sound_assets(campaign_id);
  CREATE TABLE IF NOT EXISTS sound_state (
    campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,state_json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sound_commands (
    campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,command_id TEXT NOT NULL,
    request_json TEXT NOT NULL,PRIMARY KEY(campaign_id,command_id)
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (21,datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS sound_playlists (
    id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    playlist_json TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS sound_playlists_campaign_idx ON sound_playlists(campaign_id);
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (22,datetime('now'));`);
  const soundColumns = db.prepare('PRAGMA table_info(sound_assets)').all() as { name: string }[];
  if (!soundColumns.some(column => column.name === 'tags_json')) db.exec("ALTER TABLE sound_assets ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'");
  if (!soundColumns.some(column => column.name === 'archived')) db.exec('ALTER TABLE sound_assets ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  if (!soundColumns.some(column => column.name === 'revision')) db.exec('ALTER TABLE sound_assets ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
  db.exec(`CREATE TABLE IF NOT EXISTS scene_sound_settings (
    scene_id TEXT PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,
    playlist_id TEXT REFERENCES sound_playlists(id),autoplay INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 1
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (23,datetime('now'));`);
  db.exec(`CREATE TABLE IF NOT EXISTS voice_settings (
    campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
    settings_json TEXT NOT NULL
  );
  INSERT OR IGNORE INTO schema_migrations(version,applied_at) VALUES (24,datetime('now'));`);
  return db;
}
