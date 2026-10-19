import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Database } from './database.js';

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
  id: string;
  campaignId: string;
  participantId: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
};

type CharacterRow = {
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
  const characters = db.prepare(`SELECT id,participant_id participantId,name,created_at createdAt,updated_at updatedAt
    FROM characters WHERE campaign_id=? ORDER BY name COLLATE NOCASE`).all(campaignId);
  const joinRequests = db.prepare(`SELECT id,display_name displayName,status,participant_id participantId,
    created_at createdAt,resolved_at resolvedAt,claimed_at claimedAt FROM join_requests WHERE campaign_id=? ORDER BY created_at`).all(campaignId);
  return {
    format: 'mesa-viva-campaign',
    version: 1,
    exportedAt: now(),
    campaign: { ...campaign, roomOpen: Boolean(campaign.roomOpen) },
    participants,
    characters,
    joinRequests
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
  const rows = db.prepare(`SELECT id,campaign_id,participant_id,name,created_at,updated_at
    FROM characters WHERE campaign_id=? ORDER BY name COLLATE NOCASE`).all(campaignId) as unknown as CharacterRow[];
  return rows.map(mapCharacter);
}

export function createCharacter(db: Database, campaignId: string, input: { name: string; participantId?: string | null }): CharacterRecord {
  const campaign = db.prepare('SELECT id FROM campaigns WHERE id=? AND archived_at IS NULL').get(campaignId);
  if (!campaign) throw new Error('campaign_not_found');
  const name = input.name.trim();
  if (name.length < 2 || name.length > 60) throw new Error('invalid_character_name');
  if (input.participantId) assertParticipantInCampaign(db, input.participantId, campaignId);
  const id = randomUUID();
  const stamp = now();
  db.prepare(`INSERT INTO characters(id,campaign_id,participant_id,name,created_at,updated_at) VALUES (?,?,?,?,?,?)`)
    .run(id, campaignId, input.participantId ?? null, name, stamp, stamp);
  return mapCharacter(db.prepare('SELECT id,campaign_id,participant_id,name,created_at,updated_at FROM characters WHERE id=?').get(id) as unknown as CharacterRow);
}

export function assignCharacter(db: Database, characterId: string, participantId: string | null): CharacterRecord {
  const character = db.prepare('SELECT id,campaign_id campaignId FROM characters WHERE id=?').get(characterId) as { id: string; campaignId: string } | undefined;
  if (!character) throw new Error('character_not_found');
  if (participantId) assertParticipantInCampaign(db, participantId, character.campaignId);
  db.prepare('UPDATE characters SET participant_id=?,updated_at=? WHERE id=?').run(participantId, now(), characterId);
  return mapCharacter(db.prepare('SELECT id,campaign_id,participant_id,name,created_at,updated_at FROM characters WHERE id=?').get(characterId) as unknown as CharacterRow);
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
