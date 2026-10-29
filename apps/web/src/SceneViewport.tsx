import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import type { SceneSummary, SceneTokenSummary, SceneObstacle, TokenMoveRequest } from '@mesa-viva/protocol';
import { SceneVisionFog } from './SceneVisionFog';
import { SceneDarkvisionMap } from './VisionMasks';
import { measureMapPath, snapMapPoint } from '@mesa-viva/domain';
import type { MeasurementPolicy, Point } from '@mesa-viva/domain';
import { SceneRuler } from './SceneRuler';
import './ruler.css';
import { useSceneTableTools } from './SceneTableTools';

type Camera = { x: number; y: number; scale: number };
type MoveHandler = (id: string, x: number, y: number, request: TokenMoveRequest) => boolean | Promise<boolean>;
const initialCamera: Camera = { x: 0, y: 0, scale: 1 };
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

export function SceneViewport({ scene, imageUrl, storageKey, panEnabled = true, className = '', tokens = [], movableTokenIds = [], tokenImageBase = '/api/library', tokenImageUrl, onMoveToken, showObstacles = false, selectedObstacleId, onSelectObstacle, onDrawObstacle, showFogRegions = false, showLights = false, onMapPoint, drawShape = 'line', rulerEnabled, onRulerEnabledChange }: { scene: SceneSummary; imageUrl: string; storageKey: string; panEnabled?: boolean; showObstacles?: boolean; showFogRegions?: boolean; showLights?: boolean; onMapPoint?: (point: SceneObstacle['a']) => void; drawShape?: 'line' | 'rectangle'; selectedObstacleId?: string; onSelectObstacle?: (id: string) => void; onDrawObstacle?: (line: Pick<SceneObstacle, 'a' | 'b'>) => void; className?: string; tokens?: SceneTokenSummary[]; movableTokenIds?: string[]; tokenImageBase?: string; tokenImageUrl?: (token: SceneTokenSummary) => string; onMoveToken?: MoveHandler; rulerEnabled?: boolean; onRulerEnabledChange?: (enabled: boolean) => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const gridInstanceId = useId();
  const imageRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; camera: Camera } | null>(null);
  const savedRef = useRef(false);
  const [camera, setCamera] = useState<Camera>(initialCamera);
  const [ready, setReady] = useState(false);
  const [lineStart, setLineStart] = useState<SceneObstacle['a'] | null>(null);
  const [lineCursor, setLineCursor] = useState<SceneObstacle['a'] | null>(null);
  const [localRulerEnabled, setLocalRulerEnabled] = useState(false);
  const [rulerPoints, setRulerPoints] = useState<Point[]>([]);
  const [rulerCursor, setRulerCursor] = useState<Point | null>(null);
  const [rulerFinished, setRulerFinished] = useState(false);
  const [rulerSnap, setRulerSnap] = useState(scene.snapEnabled);
  const [rulerPolicy, setRulerPolicy] = useState<MeasurementPolicy>('grid');
  const measuring = rulerEnabled ?? localRulerEnabled;
  const tableTools = useSceneTableTools(scene, camera.scale, () => {
    if (onRulerEnabledChange) onRulerEnabledChange(false); else setLocalRulerEnabled(false);
  });
  useEffect(() => { if (measuring) tableTools.stop(); }, [measuring]);
  const rulerScale = { ...scene, snapEnabled: rulerSnap };
  const lastRulerPoint = rulerPoints.at(-1);
  const rulerHasPreview = Boolean(!rulerFinished && lastRulerPoint && rulerCursor && rulerPoints.length < 128 && Math.hypot(lastRulerPoint.x - rulerCursor.x, lastRulerPoint.y - rulerCursor.y) > .0000001);
  const displayedRulerPoints = rulerHasPreview ? [...rulerPoints, rulerCursor!] : rulerPoints;
  const rulerMeasurement = measureMapPath(displayedRulerPoints, rulerScale, rulerPolicy);
  function clearRuler() { setRulerPoints([]); setRulerCursor(null); setRulerFinished(false); }
  function finishRuler() {
    if (rulerHasPreview) setRulerPoints(displayedRulerPoints);
    setRulerCursor(null); setRulerFinished(true);
  }
  function toggleRuler() {
    tableTools.stop();
    const next = !measuring;
    if (onRulerEnabledChange) onRulerEnabledChange(next); else setLocalRulerEnabled(next);
    setRulerCursor(null);
  }
  useEffect(() => {
    clearRuler(); setRulerSnap(scene.snapEnabled); setRulerPolicy('grid');
  }, [scene.id, scene.gridKind, scene.gridSize, scene.gridOffsetX, scene.gridOffsetY, scene.snapEnabled]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!measuring || !stageRef.current?.contains(document.activeElement) || ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes((event.target as HTMLElement).tagName)) return;
      if (event.key === 'Escape') { event.preventDefault(); clearRuler(); }
      if (event.key === 'Enter' && rulerPoints.length) { event.preventDefault(); finishRuler(); }
      if (event.key === 'Backspace') { event.preventDefault(); setRulerPoints(points => points.slice(0, -1)); setRulerCursor(null); setRulerFinished(false); }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [measuring, rulerPoints, rulerCursor, rulerFinished]);
  const drawingEnabled = Boolean(onDrawObstacle);
  useEffect(() => {
    setLineStart(null); setLineCursor(null);
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') { setLineStart(null); setLineCursor(null); } };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [scene.id, drawingEnabled, drawShape]);
  function mapPoint(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: clamp((event.clientX - rect.left - camera.x) / camera.scale / scene.imageWidth, 0, 1), y: clamp((event.clientY - rect.top - camera.y) / camera.scale / scene.imageHeight, 0, 1) };
  }
  const isMapControl = (target: EventTarget) => target instanceof Element && Boolean(target.closest('.scene-camera-controls,.scene-ruler-controls,.scene-table-controls'));
  function rulerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (tableTools.active && event.button === 0 && !isMapControl(event.target)) {
      event.preventDefault(); event.stopPropagation(); tableTools.mark(mapPoint(event)); return;
    }
    if (!measuring || event.button !== 0 || isMapControl(event.target)) return;
    event.preventDefault(); event.stopPropagation(); stageRef.current?.focus({ preventScroll: true });
    const point = snapMapPoint(mapPoint(event), rulerScale);
    if (rulerFinished || !rulerPoints.length) { setRulerPoints([point]); setRulerFinished(false); }
    else if (rulerPoints.length < 128 && lastRulerPoint && Math.hypot(lastRulerPoint.x - point.x, lastRulerPoint.y - point.y) > .0000001) setRulerPoints(points => [...points, point]);
    setRulerCursor(point);
  }

  useEffect(() => {
    savedRef.current = false;
    setReady(false);
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Camera | null;
      if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y) && Number.isFinite(stored.scale)) {
        setCamera({ x: stored.x, y: stored.y, scale: clamp(stored.scale, .03, 8) });
        savedRef.current = true;
      } else setCamera(initialCamera);
    } catch { setCamera(initialCamera); }
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(storageKey, JSON.stringify(camera));
  }, [camera, ready, storageKey]);

  useEffect(() => {
    if (scene.layers.background.visible) return;
    setReady(true);
    if (!savedRef.current) window.requestAnimationFrame(fit);
  }, [scene.id, scene.layers.background.visible]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const rect = stage.getBoundingClientRect();
      const pointX = event.clientX - rect.left;
      const pointY = event.clientY - rect.top;
      const factor = Math.exp(-event.deltaY * .0015);
      setCamera(current => {
        const scale = clamp(current.scale * factor, .03, 8);
        const worldX = (pointX - current.x) / current.scale;
        const worldY = (pointY - current.y) / current.scale;
        return { x: pointX - worldX * scale, y: pointY - worldY * scale, scale };
      });
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  function fit() {
    const stage = stageRef.current;
    const image = imageRef.current;
    if (!stage) return;
    const width = image?.naturalWidth || scene.imageWidth;
    const height = image?.naturalHeight || scene.imageHeight;
    if (!width || !height) return;
    const padding = 36;
    const scale = clamp(Math.min((stage.clientWidth - padding * 2) / width, (stage.clientHeight - padding * 2) / height), .03, 4);
    setCamera({ x: (stage.clientWidth - width * scale) / 2, y: (stage.clientHeight - height * scale) / 2, scale });
  }

  function imageLoaded() {
    setReady(true);
    if (!savedRef.current) window.requestAnimationFrame(fit);
  }

  function zoom(nextScale: number, clientX?: number, clientY?: number) {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const pointX = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const pointY = (clientY ?? rect.top + rect.height / 2) - rect.top;
    setCamera(current => {
      const scale = clamp(nextScale, .03, 8);
      const worldX = (pointX - current.x) / current.scale;
      const worldY = (pointY - current.y) / current.scale;
      return { x: pointX - worldX * scale, y: pointY - worldY * scale, scale };
    });
  }

  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button === 0 && onMapPoint) { onMapPoint(mapPoint(event)); return; }
    if (event.button === 0 && onDrawObstacle) {
      const point = mapPoint(event);
      if (lineStart) { onDrawObstacle({ a: lineStart, b: point }); setLineStart(null); setLineCursor(null); }
      else { setLineStart(point); setLineCursor(point); }
      return;
    }
    if ((!panEnabled && event.button !== 1) || (event.button !== 0 && event.button !== 1)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, camera };
  }

  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (measuring && !rulerFinished && rulerPoints.length && !isMapControl(event.target) && !dragRef.current) setRulerCursor(snapMapPoint(mapPoint(event), rulerScale));
    if (lineStart && onDrawObstacle) setLineCursor(mapPoint(event));
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setCamera({ ...drag.camera, x: drag.camera.x + event.clientX - drag.startX, y: drag.camera.y + event.clientY - drag.startY });
  }

  function pointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  }

  const worldStyle = { width: scene.imageWidth, height: scene.imageHeight, transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})` } as CSSProperties;
  const gridPatternId = `grid-${gridInstanceId.replace(/:/g, '')}-${scene.gridKind}-${scene.gridSize}-${scene.gridOffsetX}-${scene.gridOffsetY}`;
  const hexGrid = scene.gridKind === 'hex-pointy' || scene.gridKind === 'hex-flat' ? hexPattern(scene.gridSize, scene.gridKind === 'hex-pointy') : null;
  return <div ref={stageRef} className={`scene-stage scene-viewport ${panEnabled ? 'can-pan' : ''} ${measuring ? 'scene-ruler-mode' : ''} ${className}`} tabIndex={0} onPointerDownCapture={rulerDown} onDragStart={event => event.preventDefault()} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd}>
    <div className="scene-camera-content" style={worldStyle}>
      {scene.layers.background.visible && <img ref={imageRef} src={imageUrl} alt={`Mapa de ${scene.name}`} draggable={false} onLoad={imageLoaded} width={scene.imageWidth} height={scene.imageHeight}/>} 
      {!scene.layers.background.visible && <img ref={imageRef} className="scene-measure-image" src={imageUrl} alt="" draggable={false} onLoad={imageLoaded} width={scene.imageWidth} height={scene.imageHeight}/>} 
      {scene.layers.background.visible && <SceneDarkvisionMap scene={scene} imageUrl={imageUrl}/>}
      {scene.layers.grid.visible && scene.gridKind !== 'none' && <svg className="scene-grid-svg" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true"><defs><pattern id={gridPatternId} patternUnits="userSpaceOnUse" width={hexGrid?.width ?? scene.gridSize} height={hexGrid?.height ?? scene.gridSize} patternTransform={`translate(${scene.gridOffsetX} ${scene.gridOffsetY})`}>
        <path d={hexGrid?.path ?? `M ${scene.gridSize} 0 H 0 V ${scene.gridSize}`} fill="none" stroke={scene.gridColor} strokeWidth={scene.gridThickness} strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      </pattern></defs><rect width="100%" height="100%" fill={`url(#${gridPatternId})`} opacity={scene.gridOpacity}/></svg>}
      {showObstacles && scene.layers.objects.visible && <svg className="scene-obstacles-svg" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`}>
        {(scene.obstacles ?? []).map(obstacle => <g key={obstacle.id}>
          <line x1={obstacle.a.x * scene.imageWidth} y1={obstacle.a.y * scene.imageHeight} x2={obstacle.b.x * scene.imageWidth} y2={obstacle.b.y * scene.imageHeight} stroke={obstacle.id === selectedObstacleId ? '#fff0b5' : obstacle.kind === 'window' ? '#70c6e8' : obstacle.kind === 'door' ? '#d8aa5c' : '#e27c72'} strokeWidth={obstacle.id === selectedObstacleId ? 5 : 3} strokeDasharray={obstacle.open ? '8 6' : undefined} vectorEffect="non-scaling-stroke"/>
          {!drawingEnabled && onSelectObstacle && <line x1={obstacle.a.x * scene.imageWidth} y1={obstacle.a.y * scene.imageHeight} x2={obstacle.b.x * scene.imageWidth} y2={obstacle.b.y * scene.imageHeight} stroke="transparent" strokeWidth="16" vectorEffect="non-scaling-stroke" style={{ pointerEvents: 'stroke', cursor: 'pointer' }} onPointerDown={event => { event.stopPropagation(); onSelectObstacle(obstacle.id); }}/>} 
        </g>)}
        {lineStart && lineCursor && <line x1={lineStart.x * scene.imageWidth} y1={lineStart.y * scene.imageHeight} x2={lineCursor.x * scene.imageWidth} y2={lineCursor.y * scene.imageHeight} stroke="#fff0b5" strokeWidth="3" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>}
      </svg>}
      {showLights && scene.layers.lighting.visible && <svg className="scene-light-guides" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true">{scene.lighting?.sources.map(source => {
        const position = source.tokenId ? scene.tokens.find(token => token.id === source.tokenId) ?? source : source;
        const unit = scene.gridSize * (scene.gridKind === 'hex-flat' || scene.gridKind === 'hex-pointy' ? Math.sqrt(3) / 2 : 1) / scene.metersPerCell;
        return <g key={source.id} opacity={source.enabled ? 1 : .3}><circle cx={position.x * scene.imageWidth} cy={position.y * scene.imageHeight} r={source.dimMeters * unit} fill="#edc276" fillOpacity=".06" stroke="#edc276" strokeWidth="1" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/><circle cx={position.x * scene.imageWidth} cy={position.y * scene.imageHeight} r={source.brightMeters * unit} fill="#edc276" fillOpacity=".1" stroke="#edc276" strokeWidth="1" vectorEffect="non-scaling-stroke"/><circle cx={position.x * scene.imageWidth} cy={position.y * scene.imageHeight} r="5" fill="#ffdf99"/></g>;
      })}</svg>}
      {showFogRegions && <svg className="scene-manual-fog-svg" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true">
        {scene.vision?.regions?.map(region => <rect key={region.id} x={region.a.x * scene.imageWidth} y={region.a.y * scene.imageHeight} width={(region.b.x - region.a.x) * scene.imageWidth} height={(region.b.y - region.a.y) * scene.imageHeight} fill={region.mode === 'reveal' ? '#9abd75' : '#d47870'} fillOpacity="0.1" stroke={region.mode === 'reveal' ? '#9abd75' : '#d47870'} strokeWidth="1" vectorEffect="non-scaling-stroke"/>)}
        {drawShape === 'rectangle' && lineStart && lineCursor && <rect x={Math.min(lineStart.x, lineCursor.x) * scene.imageWidth} y={Math.min(lineStart.y, lineCursor.y) * scene.imageHeight} width={Math.abs(lineStart.x - lineCursor.x) * scene.imageWidth} height={Math.abs(lineStart.y - lineCursor.y) * scene.imageHeight} fill="#f0d49b" fillOpacity=".15" stroke="#f0d49b" strokeWidth="2" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>}
      </svg>}
      {scene.layers.tokens.visible && tokens.map(token => {
        const resolvedImageUrl = tokenImageUrl?.(token);
        return <SceneToken key={token.id} token={token} scene={scene} movable={movableTokenIds.includes(token.id)} imageBase={tokenImageBase} {...(resolvedImageUrl ? { imageUrl: resolvedImageUrl } : {})} {...(onMoveToken ? { onMove: onMoveToken } : {})}/>;
      })}
      <SceneVisionFog scene={scene}/>
      {tableTools.overlay}
      {measuring && displayedRulerPoints.length > 0 && <SceneRuler scene={scene} points={displayedRulerPoints} segments={rulerMeasurement.segments} scale={camera.scale} preview={rulerHasPreview}/>}
    </div>
    <div className={`scene-ruler-controls ${measuring ? 'is-measuring' : ''}`} onPointerDown={event => event.stopPropagation()}>
      <button type="button" aria-pressed={measuring} onClick={toggleRuler}>↔ Régua</button>
      {measuring && <>
        <label><input type="checkbox" disabled={scene.gridKind === 'none'} checked={rulerSnap && scene.gridKind !== 'none'} onChange={event => { setRulerSnap(event.target.checked); clearRuler(); }}/> Encaixar no grid</label>
        {scene.gridKind === 'square' && rulerSnap && <select aria-label="Política de medição da régua" value={rulerPolicy} onChange={event => setRulerPolicy(event.target.value as MeasurementPolicy)}><option value="grid">Diagonal: 1 célula</option><option value="alternating">Diagonal: alternar 1 / 2 células</option><option value="euclidean">Distância euclidiana</option></select>}
        <button type="button" disabled={!rulerPoints.length} onClick={() => { setRulerPoints(points => points.slice(0, -1)); setRulerCursor(null); setRulerFinished(false); }}>Desfazer ponto</button>
        <button type="button" disabled={!rulerPoints.length} onClick={finishRuler}>Concluir</button>
        <button type="button" disabled={!rulerPoints.length} onClick={clearRuler}>Limpar</button>
        <output>{rulerFinished ? 'Total' : 'Prévia'}: {Number(rulerMeasurement.total.toFixed(2)).toLocaleString('pt-BR')} m</output>
        <span className="scene-ruler-help">Clique para marcar pontos · Enter conclui · Esc limpa · até 128 pontos. Nova medição: clique após concluir. Botão do meio arrasta o mapa. Medição privada: não move tokens, não valida colisão/terreno e não muda a cobrança do combate.</span>
      </>}
    </div>
    {tableTools.controls}
    <div className="scene-camera-controls" onPointerDown={event => event.stopPropagation()}>
      <button onClick={() => zoom(camera.scale / 1.25)} aria-label="Diminuir zoom">−</button><span>{Math.round(camera.scale * 100)}%</span><button onClick={() => zoom(camera.scale * 1.25)} aria-label="Aumentar zoom">＋</button><button onClick={fit}>Enquadrar</button>
    </div>
    <div className="scene-stage-status"><span>{scene.gridKind === 'none' ? 'Sem grid' : scene.gridKind}</span><span>{scene.metersPerCell} m por célula</span><span>{panEnabled ? 'Arraste para mover' : movableTokenIds.length ? 'Arraste tokens autorizados' : 'Câmera bloqueada nesta ferramenta'}</span></div>
  </div>;
}

function hexPattern(size: number, pointy: boolean) {
  const radius = size / 2;
  const root3 = Math.sqrt(3);
  const hexWidth = root3 * radius;
  const hexHeight = root3 * radius;
  const width = pointy ? hexWidth : radius * 3;
  const height = pointy ? radius * 3 : hexHeight;
  const baseCenters: Array<[number, number]> = pointy
    ? [[hexWidth / 2, radius], [0, radius * 2.5]]
    : [[radius, hexHeight / 2], [radius * 2.5, 0]];
  const centers: Array<[number, number]> = [];
  for (const [baseX, baseY] of baseCenters) {
    for (let column = -1; column <= 1; column++) {
      for (let row = -1; row <= 1; row++) centers.push([baseX + column * width, baseY + row * height]);
    }
  }
  const path = centers.map(([cx, cy]) => Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 3) * index + (pointy ? -Math.PI / 2 : 0);
    return `${index ? 'L' : 'M'} ${cx + Math.cos(angle) * radius} ${cy + Math.sin(angle) * radius}`;
  }).join(' ') + ' Z').join(' ');
  return { width, height, path };
}

function SceneToken({ token, scene, movable, imageBase, imageUrl, onMove }: { token: SceneTokenSummary; scene: SceneSummary; movable: boolean; imageBase: string; imageUrl?: string; onMove?: MoveHandler }) {
  const stageRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointerId: number; rect: DOMRect; request: TokenMoveRequest } | null>(null);
  const [position, setPosition] = useState({ x: token.x, y: token.y });
  const [saving, setSaving] = useState(false);
  const pending = useRef<TokenMoveRequest | null>(null);
  const sending = useRef<Promise<void> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmed = useRef({ x: token.x, y: token.y });
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  useEffect(() => {
    confirmed.current = { x: token.x, y: token.y };
    if (!drag.current && !sending.current) setPosition(confirmed.current);
  }, [token.x, token.y]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    const request = drag.current?.request;
    drag.current = null;
    if (request) {
      pending.current = { ...request, phase: 'cancel', path: [...request.path] };
      void flushMovement();
    }
  }, []);
  async function flushMovement() {
    if (sending.current) { await sending.current; if (pending.current) await flushMovement(); return; }
    const request = pending.current;
    if (!request || !onMoveRef.current) return;
    pending.current = null;
    const point = request.phase === 'cancel' ? request.origin : request.path.at(-1) ?? request.origin;
    const task = (async () => {
      try {
        const accepted = await onMoveRef.current!(token.id, point.x, point.y, request);
        if (!accepted && !drag.current) setPosition(request.origin);
      } catch { if (!drag.current) setPosition(request.origin); }
    })();
    sending.current = task;
    await task;
    sending.current = null;
    if (!drag.current && !pending.current) setPosition(confirmed.current);
  }
  function recordPoint(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = drag.current!;
    const point = { x: Math.max(0, Math.min(1, (event.clientX - current.rect.left) / current.rect.width)), y: Math.max(0, Math.min(1, (event.clientY - current.rect.top) / current.rect.height)) };
    const last = current.request.path.at(-1) ?? current.request.origin;
    if (current.request.path.length < 256 && (Math.hypot((point.x - last.x) * scene.imageWidth, (point.y - last.y) * scene.imageHeight) >= 4 || event.type === 'pointerup')) current.request.path.push(point);
    return current.request.path.at(-1) ?? current.request.origin;
  }
  function move(event: ReactPointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    event.stopPropagation();
    setPosition(recordPoint(event));
    const request = drag.current.request;
    pending.current = { ...request, phase: 'preview', path: [...request.path] };
    schedulePreview();
  }
  function schedulePreview() {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      if (!drag.current) return;
      const request = drag.current.request;
      if (request.path.length) pending.current = { ...request, phase: 'preview', path: [...request.path] };
      void flushMovement(); schedulePreview();
    }, 200);
  }
  async function finishMove(event: ReactPointerEvent<HTMLButtonElement>, cancel = false) {
    if (drag.current?.pointerId !== event.pointerId) return;
    event.stopPropagation();
    if (!cancel) recordPoint(event);
    const request = drag.current.request;
    drag.current = null;
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    pending.current = { ...request, phase: cancel ? 'cancel' : 'commit', path: request.path.length ? [...request.path] : [request.origin] };
    setSaving(true);
    try { await flushMovement(); } finally { setSaving(false); }
  }
  const base = scene.gridKind === 'none' ? 48 : scene.gridSize * (scene.gridKind === 'square' ? 1 : Math.sqrt(3) / 2);
  // Preview unsaved grid changes using the same cell centers as committed movement.
  const alignedPosition = snapMapPoint(position, scene);
  const tokenStyle = { left: alignedPosition.x * 100 + '%', top: alignedPosition.y * 100 + '%', width: Math.max(24, base * token.visualSize) + 'px', height: Math.max(24, base * token.visualSize) + 'px', '--footprint': base * token.footprint + 'px', transform: 'translate(-50%,-50%) rotate(' + token.rotation + 'deg)' } as CSSProperties;
  return <button ref={stageRef} type="button" className={'scene-token-marker ' + (movable && !token.locked ? 'movable ' : '') + (token.locked ? 'locked ' : '') + (token.monochrome ? 'monochrome ' : '') + (saving ? 'saving' : '')} style={tokenStyle} title={token.name} onPointerDown={event => {
    if (!movable || token.locked || saving || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, rect: event.currentTarget.parentElement!.getBoundingClientRect(), request: { commandId: crypto.randomUUID(), phase: 'preview', origin: { x: token.x, y: token.y }, path: [] } };
  }} onPointerMove={move} onPointerUp={event => { void finishMove(event); }} onPointerCancel={event => { void finishMove(event, true); }}>
    {token.assetId ? <span className="scene-token-portrait"><img src={imageUrl ?? imageBase + '/' + token.assetId + '/image'} alt="" draggable={false}/></span> : <span>{token.name.slice(0, 2).toUpperCase()}</span>}
  </button>;
}
