import type { SceneSummary } from '@mesa-viva/protocol';
import { useId, useMemo } from 'react';

export function useVisionMaskPrefix(scene: SceneSummary, kind: string) {
  const instance = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const revision = useMemo(() => {
    const geometry = JSON.stringify([scene.imageWidth, scene.imageHeight, scene.vision]);
    let hash = 2166136261;
    for (let index = 0; index < geometry.length; index++) {
      hash = Math.imul(hash ^ geometry.charCodeAt(index), 16777619);
    }
    return (hash >>> 0).toString(36);
  }, [scene.imageWidth, scene.imageHeight, scene.vision]);
  // Nested SVG masks need fresh references when their geometry changes.
  // Instance IDs also keep separate views of the same scene from sharing masks.
  return `${kind}-${instance}-${revision}`;
}

export function VisionMasks({ scene, prefix }: { scene: SceneSummary; prefix: string }) {
  const vision = scene.vision;
  const illumination = vision?.illumination;
  const rect = (fill: string, mask?: string) => <rect width={scene.imageWidth} height={scene.imageHeight} fill={fill} {...(mask ? { mask: `url(#${prefix}-${mask})` } : {})}/>;
  const polygon = (points: Array<{ x: number; y: number }> | undefined, fill: string) => points && points.length > 2 ? <polygon points={points.map(point => `${point.x * scene.imageWidth},${point.y * scene.imageHeight}`).join(' ')} fill={fill}/> : null;
  const regions = (inverse = false) => vision?.manualEnabled && vision.regions?.map(region => <rect key={region.id} x={region.a.x * scene.imageWidth} y={region.a.y * scene.imageHeight} width={(region.b.x - region.a.x) * scene.imageWidth} height={(region.b.y - region.a.y) * scene.imageHeight} fill={inverse ? 'black' : region.mode === 'reveal' ? 'white' : 'black'}/>);
  const maskProps = { maskUnits: 'userSpaceOnUse' as const, x: 0, y: 0, width: scene.imageWidth, height: scene.imageHeight };
  return <defs>
    <mask id={`${prefix}-observer`} {...maskProps}>{rect('black')}{polygon(vision?.polygon, 'white')}</mask>
    <mask id={`${prefix}-natural`} {...maskProps}>{rect(!illumination || illumination.ambient !== 'dark' ? 'white' : 'black')}{illumination?.dim.map((points, index) => <g key={index}>{polygon(points, 'white')}</g>)}</mask>
    <mask id={`${prefix}-bright`} {...maskProps}>{rect(!illumination || illumination.ambient === 'bright' ? 'white' : 'black')}{illumination?.bright.map((points, index) => <g key={index}>{polygon(points, 'white')}</g>)}</mask>
    <mask id={`${prefix}-darkvision`} {...maskProps}>{rect('black')}{polygon(illumination?.darkvision, 'white')}</mask>
    <mask id={`${prefix}-not-darkvision`} {...maskProps}>{rect('white')}{polygon(illumination?.darkvision, 'black')}</mask>
    <mask id={`${prefix}-not-natural`} {...maskProps}>{rect('white')}{rect('black', 'natural')}</mask>
    <mask id={`${prefix}-not-bright`} {...maskProps}>{rect('white')}{rect('black', 'bright')}</mask>
    <mask id={`${prefix}-lit`} {...maskProps}>{rect('black')}{rect('white', 'natural')}{polygon(illumination?.darkvision, 'white')}</mask>
    <mask id={`${prefix}-current`} {...maskProps}>{rect('black')}<g mask={`url(#${prefix}-observer)`}>{rect('white', 'lit')}</g>{regions()}</mask>
    <mask id={`${prefix}-gray`} {...maskProps}>{rect('black')}<g mask={`url(#${prefix}-current)`}><g mask={`url(#${prefix}-not-natural)`}>{rect('white', 'darkvision')}</g></g>{regions(true)}</mask>
    <mask id={`${prefix}-dim`} {...maskProps}>{rect('black')}<g mask={`url(#${prefix}-current)`}><g mask={`url(#${prefix}-not-bright)`}><g mask={`url(#${prefix}-not-darkvision)`}>{rect('white', 'natural')}</g></g>{rect('white', 'gray')}</g>{regions(true)}</mask>
    <mask id={`${prefix}-unknown`} {...maskProps}>{rect('white')}{vision?.memoryEnabled && vision.explored?.map((area, index) => <rect key={index} x={area.x * scene.imageWidth} y={area.y * scene.imageHeight} width={area.width * scene.imageWidth} height={area.height * scene.imageHeight} fill="black" shapeRendering="crispEdges"/>)}{rect('black', 'current')}{vision?.manualEnabled && vision.regions?.map(region => <rect key={region.id} x={region.a.x * scene.imageWidth} y={region.a.y * scene.imageHeight} width={(region.b.x - region.a.x) * scene.imageWidth} height={(region.b.y - region.a.y) * scene.imageHeight} fill={region.mode === 'reveal' ? 'black' : 'white'}/>)}</mask>
    <mask id={`${prefix}-memory`} {...maskProps}>{rect('white')}{rect('black', 'current')}</mask>
  </defs>;
}

export function SceneDarkvisionMap({ scene, imageUrl }: { scene: SceneSummary; imageUrl: string }) {
  const prefix = useVisionMaskPrefix(scene, 'gray-map');
  if (!scene.vision?.enabled || !scene.vision.illumination?.darkvision.length || scene.vision.polygon === undefined) return null;
  return <svg key={prefix} className="scene-darkvision-map" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true"><VisionMasks scene={scene} prefix={prefix}/><defs><filter id={`${prefix}-filter`}><feColorMatrix type="saturate" values="0"/></filter></defs><image href={imageUrl} width={scene.imageWidth} height={scene.imageHeight} preserveAspectRatio="none" filter={`url(#${prefix}-filter)`} mask={`url(#${prefix}-gray)`}/></svg>;
}
