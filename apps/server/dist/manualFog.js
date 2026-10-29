import { randomUUID } from 'node:crypto';
export function listFogRegions(db, sceneId) {
    const rows = db.prepare('SELECT id,mode,ax,ay,bx,by FROM scene_fog_regions WHERE scene_id=? ORDER BY rowid').all(sceneId);
    return rows.map(row => ({ id: row.id, mode: row.mode, a: { x: row.ax, y: row.ay }, b: { x: row.bx, y: row.by } }));
}
export function fogPointVisible(point, regions, initial) {
    let visible = initial;
    for (const region of regions) {
        if (point.x >= region.a.x && point.x <= region.b.x && point.y >= region.a.y && point.y <= region.b.y)
            visible = region.mode === 'reveal';
    }
    return visible;
}
export function changeFogRegion(db, sceneId, input, removeId) {
    const scene = db.prepare('SELECT s.campaign_id campaignId,s.layers_json layers FROM scenes s JOIN campaigns c ON c.id=s.campaign_id WHERE s.id=? AND c.archived_at IS NULL').get(sceneId);
    if (!scene)
        throw new Error('scene_not_found');
    if (JSON.parse(scene.layers).lighting?.locked)
        throw new Error('scene_layer_locked');
    if (removeId) {
        if (!db.prepare('DELETE FROM scene_fog_regions WHERE id=? AND scene_id=?').run(removeId, sceneId).changes)
            throw new Error('fog_region_not_found');
    }
    else {
        if (!input || !['reveal', 'hide'].includes(input.mode) || ![input.a?.x, input.a?.y, input.b?.x, input.b?.y].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1))
            throw new Error('invalid_fog_region');
        const ax = Math.min(input.a.x, input.b.x);
        const ay = Math.min(input.a.y, input.b.y);
        const bx = Math.max(input.a.x, input.b.x);
        const by = Math.max(input.a.y, input.b.y);
        if (bx - ax < .0001 || by - ay < .0001)
            throw new Error('invalid_fog_region');
        if (listFogRegions(db, sceneId).length >= 500)
            throw new Error('fog_region_limit');
        db.prepare('INSERT INTO scene_fog_regions(id,scene_id,mode,ax,ay,bx,by) VALUES (?,?,?,?,?,?,?)').run(randomUUID(), sceneId, input.mode, ax, ay, bx, by);
    }
    return scene.campaignId;
}
