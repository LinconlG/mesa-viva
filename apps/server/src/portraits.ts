import type { Database } from './database.js';
import { getCharacterSheet } from './campaigns.js';
import { createAsset } from './scenes.js';

export function setCharacterPortrait(db: Database, characterId: string, input: { mime: string; fileName: string; width: number; height: number }, data: Buffer) {
  const { character } = getCharacterSheet(db, characterId);
  if (!Buffer.isBuffer(data) || !data.length) throw new Error('invalid_asset_image');
  if (!Number.isFinite(input.width) || !Number.isFinite(input.height)) throw new Error('invalid_asset_dimensions');
  const validSignature = input.mime === 'image/png' ? data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : input.mime === 'image/jpeg' ? data[0] === 255 && data[1] === 216 && data[2] === 255
      : input.mime === 'image/webp' ? data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
        : input.mime === 'image/gif' && ['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6));
  if (!validSignature) throw new Error('invalid_asset_image');
  db.exec('BEGIN');
  try {
    const asset = createAsset(db, character.campaignId, { ...input, name: `Retrato de ${character.name}`, category: 'portrait' }, data);
    db.prepare('UPDATE characters SET portrait_asset_id=?,updated_at=? WHERE id=?').run(asset.id, new Date().toISOString(), characterId);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return getCharacterSheet(db, characterId).character;
}
