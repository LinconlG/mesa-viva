import { randomUUID } from 'node:crypto';
export function listObstacles(db, sceneId) {
    const rows = db.prepare('SELECT id,kind,ax,ay,bx,by,is_open FROM scene_obstacles WHERE scene_id=? ORDER BY rowid').all(sceneId);
    return rows.map(row => ({ id: row.id, kind: row.kind, a: { x: row.ax, y: row.ay }, b: { x: row.bx, y: row.by }, open: row.kind !== 'wall' && Boolean(row.is_open) }));
}
function editableScene(db, sceneId) {
    const row = db.prepare('SELECT s.layers_json layers FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL').get(sceneId);
    if (!row)
        throw new Error('scene_not_found');
    if (JSON.parse(row.layers).objects?.locked)
        throw new Error('scene_layer_locked');
}
export function saveObstacle(db, sceneId, value, id) {
    editableScene(db, sceneId);
    if (!['wall', 'door', 'window'].includes(value.kind) || ![value.a?.x, value.a?.y, value.b?.x, value.b?.y].every(coordinate => typeof coordinate === 'number' && Number.isFinite(coordinate) && coordinate >= 0 && coordinate <= 1))
        throw new Error('invalid_obstacle');
    if (Math.hypot(value.a.x - value.b.x, value.a.y - value.b.y) < .0001)
        throw new Error('invalid_obstacle');
    const open = value.kind !== 'wall' && value.open ? 1 : 0;
    if (id) {
        const result = db.prepare('UPDATE scene_obstacles SET kind=?,ax=?,ay=?,bx=?,by=?,is_open=? WHERE id=? AND scene_id=?').run(value.kind, value.a.x, value.a.y, value.b.x, value.b.y, open, id, sceneId);
        if (!result.changes)
            throw new Error('obstacle_not_found');
    }
    else {
        if (listObstacles(db, sceneId).length >= 1000)
            throw new Error('obstacle_limit');
        id = randomUUID();
        db.prepare('INSERT INTO scene_obstacles(id,scene_id,kind,ax,ay,bx,by,is_open) VALUES (?,?,?,?,?,?,?,?)').run(id, sceneId, value.kind, value.a.x, value.a.y, value.b.x, value.b.y, open);
    }
    return listObstacles(db, sceneId);
}
export function deleteObstacle(db, sceneId, id) {
    editableScene(db, sceneId);
    if (!db.prepare('DELETE FROM scene_obstacles WHERE id=? AND scene_id=?').run(id, sceneId).changes)
        throw new Error('obstacle_not_found');
    return listObstacles(db, sceneId);
}
function pointDistance(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
}
function intersects(a, b, c, d) {
    const cross = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    if (Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.max(c.x, d.x) < Math.min(a.x, b.x) || Math.max(a.y, b.y) < Math.min(c.y, d.y) || Math.max(c.y, d.y) < Math.min(a.y, b.y))
        return false;
    return cross(a, b, c) * cross(a, b, d) <= 0 && cross(c, d, a) * cross(c, d, b) <= 0;
}
export function movementHitsObstacle(db, sceneId, from, to, width, height, radius) {
    const pixels = (point) => ({ x: point.x * width, y: point.y * height });
    const start = pixels(from);
    const end = pixels(to);
    return listObstacles(db, sceneId).filter(obstacle => obstacle.kind === 'wall' || !obstacle.open).some(obstacle => {
        const a = pixels(obstacle.a);
        const b = pixels(obstacle.b);
        return intersects(start, end, a, b) || Math.min(pointDistance(start, a, b), pointDistance(end, a, b), pointDistance(a, start, end), pointDistance(b, start, end)) < radius - .001;
    });
}
