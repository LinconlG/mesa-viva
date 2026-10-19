export type GridKind = 'square' | 'hex-pointy' | 'hex-flat' | 'none';
export type Point = Readonly<{ x: number; y: number }>;
export type Segment = Readonly<{ a: Point; b: Point }>;

const round = (value: number, step: number) => Math.round(value / step) * step;

/** Snap visual proof for all supported layouts. Hex math is axial and returns pixel centers. */
export function snapPoint(point: Point, grid: GridKind, size: number): Point {
  if (grid === 'none') return point;
  if (grid === 'square') return { x: Math.floor(point.x / size) * size + size / 2, y: Math.floor(point.y / size) * size + size / 2 };
  const radius = size / Math.sqrt(3);
  if (grid === 'hex-pointy') {
    const q = (Math.sqrt(3) / 3 * point.x - point.y / 3) / radius;
    const r = (2 * point.y / 3) / radius;
    const hex = cubeRound(q, r);
    return { x: radius * Math.sqrt(3) * (hex.q + hex.r / 2), y: radius * 1.5 * hex.r };
  }
  const q = (2 * point.x / 3) / radius;
  const r = (-point.x / 3 + Math.sqrt(3) / 3 * point.y) / radius;
  const hex = cubeRound(q, r);
  return { x: radius * 1.5 * hex.q, y: radius * Math.sqrt(3) * (hex.r + hex.q / 2) };
}

function cubeRound(q: number, r: number): {q: number; r: number} {
  let x = Math.round(q), z = Math.round(r), y = Math.round(-q-r);
  const dx=Math.abs(x-q),dy=Math.abs(y+q+r),dz=Math.abs(z-r);
  if(dx>dy&&dx>dz)x=-y-z;else if(dy>dz)y=-x-z;else z=-x-y;
  return {q:x,r:z};
}

/** Swept-circle collision: blocks crossing or ending within token radius of a wall. */
export function collidesWithWall(from: Point, to: Point, wall: Segment, radius = 0): boolean {
  return segmentsIntersect(from,to,wall.a,wall.b) || pointSegmentDistance(to,wall) <= radius || pointSegmentDistance(from,wall) <= radius;
}
function cross(a: Point,b: Point,c: Point){return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)}
function segmentsIntersect(a:Point,b:Point,c:Point,d:Point){const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);return ab1*ab2<=0&&cd1*cd2<=0}
function pointSegmentDistance(p:Point,s:Segment){const dx=s.b.x-s.a.x,dy=s.b.y-s.a.y;const l2=dx*dx+dy*dy;if(l2===0)return Math.hypot(p.x-s.a.x,p.y-s.a.y);const t=Math.max(0,Math.min(1,((p.x-s.a.x)*dx+(p.y-s.a.y)*dy)/l2));return Math.hypot(p.x-(s.a.x+t*dx),p.y-(s.a.y+t*dy))}

/** Linear voice curve from full-volume distance to silence. Walls never enter this calculation. */
export function attenuation(distance: number, fullVolumeDistance: number, maximumDistance: number): number {
  if (maximumDistance <= fullVolumeDistance) throw new RangeError('maximumDistance must exceed fullVolumeDistance');
  if (distance <= fullVolumeDistance) return 1;
  if (distance >= maximumDistance) return 0;
  return 1 - (distance - fullVolumeDistance) / (maximumDistance - fullVolumeDistance);
}
