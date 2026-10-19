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

export function raycastDistance(origin: Point, angle: number, obstacle: Segment, maximumDistance: number): number | null {
  const ray = { x: Math.cos(angle), y: Math.sin(angle) };
  const segment = { x: obstacle.b.x - obstacle.a.x, y: obstacle.b.y - obstacle.a.y };
  const offset = { x: obstacle.a.x - origin.x, y: obstacle.a.y - origin.y };
  const denominator = ray.x * segment.y - ray.y * segment.x;
  if (Math.abs(denominator) < 1e-9) return null;
  const distance = (offset.x * segment.y - offset.y * segment.x) / denominator;
  const alongSegment = (offset.x * ray.y - offset.y * ray.x) / denominator;
  if (distance < 0 || distance > maximumDistance || alongSegment < 0 || alongSegment > 1) return null;
  return distance;
}

/** Visibility boundary from radial rays plus rays around every obstacle endpoint. */
export function visibilityPolygon(origin: Point, radius: number, obstacles: readonly Segment[], samples = 180): Point[] {
  const epsilon = 0.00001;
  const fullTurn = Math.PI * 2;
  const normalizeAngle = (angle: number) => (angle % fullTurn + fullTurn) % fullTurn;
  const angles: number[] = [];
  for (let index = 0; index < samples; index++) angles.push(index / samples * fullTurn);
  for (const obstacle of obstacles) {
    for (const endpoint of [obstacle.a, obstacle.b]) {
      const angle = Math.atan2(endpoint.y - origin.y, endpoint.x - origin.x);
      angles.push(normalizeAngle(angle - epsilon), normalizeAngle(angle), normalizeAngle(angle + epsilon));
    }
  }
  angles.sort((a,b) => a-b);
  const orderedAngles = angles.filter((angle,index) => index === 0 || Math.abs(angle - angles[index-1]!) > 1e-8);
  return orderedAngles.map(angle => {
    let distance = radius;
    for (const obstacle of obstacles) {
      const hit = raycastDistance(origin, angle, obstacle, radius);
      if (hit !== null && hit < distance) distance = hit;
    }
    return { x: origin.x + Math.cos(angle) * distance, y: origin.y + Math.sin(angle) * distance };
  });
}

/** Linear voice curve from full-volume distance to silence. Walls never enter this calculation. */
export function attenuation(distance: number, fullVolumeDistance: number, maximumDistance: number): number {
  if (maximumDistance <= fullVolumeDistance) throw new RangeError('maximumDistance must exceed fullVolumeDistance');
  if (distance <= fullVolumeDistance) return 1;
  if (distance >= maximumDistance) return 0;
  return 1 - (distance - fullVolumeDistance) / (maximumDistance - fullVolumeDistance);
}
