import type { SceneSummary } from '@mesa-viva/protocol';
import type { Database } from './database.js';
type Point = { x: number; y: number };

// Small, bounded map tiles keep exploration compact across long campaigns.
export function rememberExploration(db: Database, scene: SceneSummary, tokenId: string, origin: Point, radius: number, visible: (point: Point) => boolean, persist = true) {
  const cellSize = Math.max(8, Math.ceil(Math.max(scene.imageWidth, scene.imageHeight) / 128));
  const columns = Math.ceil(scene.imageWidth / cellSize); const rows = Math.ceil(scene.imageHeight / cellSize);
  const mapKey = JSON.stringify([scene.imageAssetId ?? scene.imageName, scene.imageWidth, scene.imageHeight, cellSize]);
  const stored = db.prepare('SELECT map_key mapKey,explored FROM scene_exploration WHERE scene_id=? AND token_id=?').get(scene.id, tokenId) as { mapKey: string; explored: Uint8Array } | undefined;
  const valid = stored?.mapKey === mapKey && stored.explored.length === columns * rows;
  const cells = valid ? Buffer.from(stored.explored) : Buffer.alloc(columns * rows);
  let changed = !valid;
  const left = Math.max(0, Math.floor((origin.x - radius) / cellSize)); const right = Math.min(columns - 1, Math.floor((origin.x + radius) / cellSize));
  const top = Math.max(0, Math.floor((origin.y - radius) / cellSize)); const bottom = Math.min(rows - 1, Math.floor((origin.y + radius) / cellSize));
  for (let row = top; row <= bottom; row++) for (let column = left; column <= right; column++) {
    const index = row * columns + column;
    if (cells[index]) continue;
    const x = column * cellSize; const y = row * cellSize;
    const endX = Math.min(x + cellSize, scene.imageWidth); const endY = Math.min(y + cellSize, scene.imageHeight);
    // Sample corners and center so tiles across visibility boundaries stay hidden.
    const points = [{ x, y }, { x: endX, y }, { x, y: endY }, { x: endX, y: endY }, { x: (x + endX) / 2, y: (y + endY) / 2 }];
    if (points.every(visible)) { cells[index] = 1; changed = true; }
  }
  if (changed && persist) db.prepare('INSERT INTO scene_exploration(scene_id,token_id,map_key,explored) VALUES (?,?,?,?) ON CONFLICT(scene_id,token_id) DO UPDATE SET map_key=excluded.map_key,explored=excluded.explored').run(scene.id, tokenId, mapKey, cells);
  const explored: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (let row = 0; row < rows; row++) {
    let start = -1;
    for (let column = 0; column <= columns; column++) {
      const revealed = column < columns && cells[row * columns + column] === 1;
      if (revealed && start < 0) start = column;
      if (!revealed && start >= 0) {
        const endX = Math.min(column * cellSize, scene.imageWidth);
        explored.push({ x: start * cellSize / scene.imageWidth, y: row * cellSize / scene.imageHeight, width: (endX - start * cellSize) / scene.imageWidth, height: Math.min(cellSize, scene.imageHeight - row * cellSize) / scene.imageHeight });
        start = -1;
      }
    }
  }
  return explored;
}
