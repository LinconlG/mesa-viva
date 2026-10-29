import type { SceneSummary } from '@mesa-viva/protocol';
import { VisionMasks, useVisionMaskPrefix } from './VisionMasks';

export function SceneVisionFog({ scene }: { scene: SceneSummary }) {
  const vision = scene.vision;
  const prefix = useVisionMaskPrefix(scene, 'fog');
  if ((!vision?.enabled && !vision?.manualEnabled) || vision.polygon === undefined) return null;
  return <svg key={prefix} className="scene-vision-fog" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true">
    <VisionMasks scene={scene} prefix={prefix}/>
    <rect width={scene.imageWidth} height={scene.imageHeight} fill="#050705" mask={`url(#${prefix}-unknown)`}/>
    {vision.memoryEnabled && <rect width={scene.imageWidth} height={scene.imageHeight} fill="#050705" opacity="0.86" mask={`url(#${prefix}-memory)`}/>}
    <rect width={scene.imageWidth} height={scene.imageHeight} fill="#050705" opacity="0.4" mask={`url(#${prefix}-dim)`}/>
  </svg>;
}
