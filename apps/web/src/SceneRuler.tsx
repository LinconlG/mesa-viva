import type { Point } from '@mesa-viva/domain';
import type { SceneSummary } from '@mesa-viva/protocol';

type LabelBox = { x: number; y: number; width: number; height: number };
const overlaps = (a: LabelBox, b: LabelBox) => Math.abs(a.x - b.x) * 2 < a.width + b.width + 8 && Math.abs(a.y - b.y) * 2 < a.height + b.height + 8;

export function SceneRuler({ scene, points, segments, scale, preview }: { scene: SceneSummary; points: readonly Point[]; segments: number[]; scale: number; preview: boolean }) {
  const screenPoints = points.map(point => ({ x: point.x * scene.imageWidth * scale, y: point.y * scene.imageHeight * scale }));
  const occupied: LabelBox[] = screenPoints.map(point => ({ ...point, width: 28, height: 28 }));
  const labels = screenPoints.slice(1).map((point, index) => {
    const previous = screenPoints[index]!;
    const middle = { x: (previous.x + point.x) / 2, y: (previous.y + point.y) / 2 };
    const length = Math.hypot(point.x - previous.x, point.y - previous.y) || 1;
    const dx = (point.x - previous.x) / length; const dy = (point.y - previous.y) / length;
    const text = `${Number((segments[index] ?? 0).toFixed(2)).toLocaleString('pt-BR')} m`;
    const width = text.length * 8.5 + 14;
    let chosen: LabelBox | null = null;
    for (let ring = 0; ring < 32 && !chosen; ring++) {
      for (const side of [-1, 1]) {
        for (const along of [0, 32, -32, 64, -64]) {
          const distance = 32 + ring * 24;
          const candidate = { x: middle.x - dy * side * distance + dx * along, y: middle.y + dx * side * distance + dy * along, width, height: 24 };
          if (!occupied.some(box => overlaps(candidate, box))) { chosen = candidate; break; }
        }
        if (chosen) break;
      }
    }
    const box = chosen ?? { ...middle, y: middle.y - 824, width, height: 24 };
    occupied.push(box);
    return { ...box, text, middle };
  });
  return <svg className="scene-ruler-svg" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true">
    {points.slice(1).map((point, index) => {
      const previous = points[index]!;
      const live = preview && index === points.length - 2;
      const label = labels[index]!;
      return <g key={index}><line x1={previous.x * scene.imageWidth} y1={previous.y * scene.imageHeight} x2={point.x * scene.imageWidth} y2={point.y * scene.imageHeight} stroke={live ? '#fff0ac' : '#6fe1dc'} strokeWidth="3" strokeDasharray={live ? '7 5' : undefined} vectorEffect="non-scaling-stroke"/><line x1={label.middle.x / scale} y1={label.middle.y / scale} x2={label.x / scale} y2={label.y / scale} stroke="#c3cbb4" strokeOpacity=".65" strokeWidth="1" vectorEffect="non-scaling-stroke"/><rect x={(label.x - label.width / 2) / scale} y={(label.y - 12) / scale} width={label.width / scale} height={24 / scale} rx={4 / scale} fill="#11170f" fillOpacity=".94"/><text x={label.x / scale} y={label.y / scale} textAnchor="middle" dominantBaseline="central" fontSize={15 / scale} fill="#fff7d8">{label.text}</text></g>;
    })}
    {points.map((point, index) => <g key={index}><circle cx={point.x * scene.imageWidth} cy={point.y * scene.imageHeight} r={12 / scale} fill="#11170f" stroke={index === points.length - 1 && preview ? '#fff0ac' : '#6fe1dc'} strokeWidth="2" vectorEffect="non-scaling-stroke"/><text x={point.x * scene.imageWidth} y={point.y * scene.imageHeight} textAnchor="middle" dominantBaseline="central" fontSize={12 / scale} fill="#fff7d8">{index + 1}</text></g>)}
  </svg>;
}
