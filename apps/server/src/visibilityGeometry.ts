export type Point = { x: number; y: number };
export type Segment = { a: Point; b: Point };
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
function rayDistance(origin: Point, angle: number, wall: Segment, range: number) {
  const ray = { x: Math.cos(angle), y: Math.sin(angle) };
  const edge = { x: wall.b.x - wall.a.x, y: wall.b.y - wall.a.y };
  const offset = { x: wall.a.x - origin.x, y: wall.a.y - origin.y };
  const denominator = cross(ray, edge);
  if (Math.abs(denominator) < 1e-10) return range;
  const distance = cross(offset, edge) / denominator; const along = cross(offset, ray) / denominator;
  return distance >= 0 && distance <= range && along >= 0 && along <= 1 ? distance : range;
}
export function pointVisible(origin: Point, point: Point, radius: number, walls: Segment[]) {
  const distance = Math.hypot(point.x - origin.x, point.y - origin.y);
  if (distance > radius || radius <= 0) return false;
  if (distance < .0001) return true;
  const angle = Math.atan2(point.y - origin.y, point.x - origin.x);
  return walls.every(wall => rayDistance(origin, angle, wall, radius) >= distance - .0001);
}
export function visibilityPolygon(origin: Point, radius: number, allWalls: Segment[], width: number, height: number) {
  if (radius <= 0) return [];
  const walls = allWalls.filter(wall => Math.max(wall.a.x, wall.b.x) >= origin.x - radius && Math.min(wall.a.x, wall.b.x) <= origin.x + radius && Math.max(wall.a.y, wall.b.y) >= origin.y - radius && Math.min(wall.a.y, wall.b.y) <= origin.y + radius);
  const angles = Array.from({ length: 240 }, (_, index) => index / 240 * Math.PI * 2);
  for (const wall of walls) for (const endpoint of [wall.a, wall.b]) {
    const angle = Math.atan2(endpoint.y - origin.y, endpoint.x - origin.x);
    for (const epsilon of [-.00001, 0, .00001]) angles.push((angle + epsilon + Math.PI * 2) % (Math.PI * 2));
  }
  angles.sort((a, b) => a - b);
  return angles.map(angle => {
    const distance = walls.reduce((nearest, wall) => Math.min(nearest, rayDistance(origin, angle, wall, radius)), radius);
    return { x: (origin.x + Math.cos(angle) * distance) / width, y: (origin.y + Math.sin(angle) * distance) / height };
  });
}
