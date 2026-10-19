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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS participants_campaign_idx ON participants(campaign_id);
    CREATE INDEX IF NOT EXISTS characters_campaign_idx ON characters(campaign_id);
    CREATE INDEX IF NOT EXISTS characters_participant_idx ON characters(participant_id);
    CREATE INDEX IF NOT EXISTS join_requests_campaign_status_idx ON join_requests(campaign_id, status);
    CREATE INDEX IF NOT EXISTS browser_sessions_token_idx ON browser_sessions(token_hash);
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (2, datetime('now'));
    INSERT OR IGNORE INTO schema_migrations(version, applied_at) VALUES (3, datetime('now'));`);
  const joinColumns = db.prepare('PRAGMA table_info(join_requests)').all() as unknown as Array<{ name: string }>;
  if (!joinColumns.some(column => column.name === 'claim_hash')) db.exec('ALTER TABLE join_requests ADD COLUMN claim_hash TEXT');
  if (!joinColumns.some(column => column.name === 'claimed_at')) db.exec('ALTER TABLE join_requests ADD COLUMN claimed_at TEXT');
  return db;
}
