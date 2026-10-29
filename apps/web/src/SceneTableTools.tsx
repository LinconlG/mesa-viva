import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, SceneSummary, ServerToClientEvents, TableArea, TablePing, TableReply } from '@mesa-viva/protocol';
import type { Point } from '@mesa-viva/domain';
import { snapMapPoint } from '@mesa-viva/domain';
import './table-tools.css';

type TableSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
type Mode = 'off' | 'area' | 'ping';
const defaults = { kind: 'circle' as TableArea['kind'], size: 6, width: 3, angle: 0, color: '#efbb65' };

export function useSceneTableTools(scene: SceneSummary, scale: number, stopRuler: () => void) {
  const [mode, setMode] = useState<Mode>('off');
  const [areas, setAreas] = useState<TableArea[]>([]);
  const [pings, setPings] = useState<Array<TablePing & { expires: number }>>([]);
  const [draft, setDraft] = useState(defaults);
  const [origin, setOrigin] = useState<Point | null>(null);
  const [selected, setSelected] = useState('');
  const [snap, setSnap] = useState(true);
  const [identity, setIdentity] = useState({ authorId: '', admin: false });
  const [message, setMessage] = useState('');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const socketRef = useRef<TableSocket | null>(null);
  const requestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unavailable = !scene.layers.effects.visible || scene.layers.effects.locked;

  useEffect(() => {
    setAreas([]); setPings([]); setSelected(''); setOrigin(null); setMode('off');
    const socket: TableSocket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('session:ready', () => socket.emit('table:watch', scene.id, result => {
      setConnected(result.ok);
      if (result.ok) { setAreas(result.areas ?? []); setIdentity({ authorId: result.authorId ?? '', admin: Boolean(result.admin) }); setMessage(''); }
      else setMessage(result.error ?? 'Cena indisponível');
    }));
    socket.on('disconnect', () => { setConnected(false); setPings([]); });
    socket.on('table:areas', payload => { if (payload.sceneId === scene.id) setAreas(payload.areas); });
    socket.on('table:ping', ping => { if (ping.sceneId === scene.id) setPings(items => [...items.slice(-9), { ...ping, expires: Date.now() + 3000 }]); });
    const timer = setInterval(() => setPings(items => items.filter(item => item.expires > Date.now())), 500);
    return () => { socket.disconnect(); socketRef.current = null; clearInterval(timer); if (requestTimer.current) clearTimeout(requestTimer.current); };
  }, [scene.id]);

  useEffect(() => {
    if (mode === 'off') return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target instanceof Element && event.target.closest('input,select,textarea'))) setMode('off');
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [mode]);

  function chooseMode(next: Mode) { setMode(mode === next ? 'off' : next); stopRuler(); setMessage(''); }
  function reply(result: TableReply) {
    if (requestTimer.current) clearTimeout(requestTimer.current);
    setBusy(false); setMessage(result.ok ? 'Alteração compartilhada' : result.error ?? 'Não foi possível compartilhar');
  }
  function beginRequest() {
    if (!connected || busy || unavailable) return false;
    setBusy(true);
    requestTimer.current = setTimeout(() => { setBusy(false); setMessage('Sem confirmação. Reconecte para conferir as áreas antes de tentar novamente.'); }, 5000);
    return true;
  }
  function mark(point: Point) {
    if (unavailable) return;
    if (mode === 'ping') {
      if (beginRequest()) socketRef.current?.emit('table:ping', { sceneId: scene.id, ...point }, reply);
    } else if (mode === 'area') setOrigin(snapMapPoint(point, { ...scene, snapEnabled: snap }));
  }
  function publish() {
    if (!origin || !beginRequest()) return;
    const id = selected || crypto.randomUUID();
    setSelected(id);
    socketRef.current?.emit('table:area', { sceneId: scene.id, area: { id, ...origin, ...draft } }, reply);
  }
  function selectArea(id: string) {
    setSelected(id);
    const area = areas.find(item => item.id === id);
    if (area) { setDraft({ kind: area.kind, size: area.size, width: area.width, angle: area.angle, color: area.color }); setOrigin({ x: area.x, y: area.y }); }
    else setOrigin(null);
  }
  const editable = !selected || !areas.some(area => area.id === selected && area.authorId !== identity.authorId && !identity.admin);
  const preview: TableArea | null = mode === 'area' && origin && editable ? { ...draft, ...origin, id: 'preview', sceneId: scene.id, authorId: identity.authorId } : null;
  const pixelsPerMeter = scene.gridSize * (scene.gridKind === 'hex-flat' || scene.gridKind === 'hex-pointy' ? Math.sqrt(3) / 2 : 1) / scene.metersPerCell;
  const controls = <div className="scene-table-controls" onPointerDown={event => event.stopPropagation()}>
    <button type="button" aria-pressed={mode === 'area'} onClick={() => chooseMode('area')}>Áreas de efeito</button>
    <button type="button" aria-pressed={mode === 'ping'} onClick={() => chooseMode('ping')}>◎ Ping</button>
    {mode !== 'off' && <button type="button" onClick={() => setMode('off')}>Sair</button>}
    {mode === 'area' && <>
      <label>Área<select value={selected} onChange={event => selectArea(event.target.value)}><option value="">Nova área</option>{areas.map((area, index) => <option key={area.id} value={area.id}>{index + 1}. {({ circle: 'Círculo', cone: 'Cone', line: 'Linha', rectangle: 'Retângulo' })[area.kind]}</option>)}</select></label>
      <label>Formato<select disabled={!editable} value={draft.kind} onChange={event => setDraft({ ...draft, kind: event.target.value as TableArea['kind'] })}><option value="circle">Círculo / esfera</option><option value="cone">Cone (90°)</option><option value="line">Linha</option><option value="rectangle">Retângulo / cubo</option></select></label>
      <label>{draft.kind === 'circle' ? 'Raio (m)' : 'Comprimento (m)'}<input disabled={!editable} type="number" min="0.1" max="1000" step="0.5" value={draft.size} onChange={event => setDraft({ ...draft, size: Number(event.target.value) })}/></label>
      {(draft.kind === 'line' || draft.kind === 'rectangle') && <label>Largura (m)<input disabled={!editable} type="number" min="0.1" max="1000" step="0.5" value={draft.width} onChange={event => setDraft({ ...draft, width: Number(event.target.value) })}/></label>}
      {draft.kind !== 'circle' && <label>Rotação (°)<input disabled={!editable} type="number" min="-360" max="360" value={draft.angle} onChange={event => setDraft({ ...draft, angle: Number(event.target.value) })}/></label>}
      <label>Cor<input disabled={!editable} type="color" value={draft.color} onChange={event => setDraft({ ...draft, color: event.target.value })}/></label>
      <label><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)}/> Encaixar origem</label>
      <button type="button" disabled={!origin || !editable || busy || !connected || unavailable} onClick={publish}>{selected ? 'Salvar área' : 'Compartilhar área'}</button>
      <button type="button" disabled={!selected || !editable || busy || !connected || unavailable} onClick={() => { if (beginRequest()) socketRef.current?.emit('table:area', { sceneId: scene.id, removeId: selected }, result => { reply(result); if (result.ok) { setSelected(''); setOrigin(null); } }); }}>Remover</button>
    </>}
    {mode !== 'off' && <small>{unavailable ? 'Desbloqueie e exiba a camada Efeitos para marcar.' : mode === 'ping' ? 'Clique no mapa: ping público por 3 segundos, sem mover câmeras.' : 'Clique para posicionar; ajuste e compartilhe. Retângulo/linha partem do centro da borda inicial. Áreas salvas na cena, sem dano ou bloqueio por paredes. Esc sai.'} {!connected && 'Sem conexão.'} {message}</small>}
  </div>;
  const overlay = scene.layers.effects.visible && <svg className="scene-table-overlay" width={scene.imageWidth} height={scene.imageHeight} viewBox={`0 0 ${scene.imageWidth} ${scene.imageHeight}`} aria-hidden="true">
    {areas.filter(area => !(preview && area.id === selected)).map(area => <AreaShape key={area.id} area={area} scene={scene} unit={pixelsPerMeter} scale={scale}/>)}
    {preview && <AreaShape area={preview} scene={scene} unit={pixelsPerMeter} scale={scale} preview/>}
    {pings.map(ping => <g key={ping.id} transform={`translate(${ping.x * scene.imageWidth} ${ping.y * scene.imageHeight}) scale(${1 / scale})`} className="scene-table-ping"><circle r="22"/><path d="M -32 0 H -10 M 10 0 H 32 M 0 -32 V -10 M 0 10 V 32"/></g>)}
  </svg>;
  return { active: mode !== 'off', mark, controls, overlay, stop: () => setMode('off') };
}

function AreaShape({ area, scene, unit, scale, preview = false }: { area: TableArea; scene: SceneSummary; unit: number; scale: number; preview?: boolean }) {
  const size = area.size * unit; const width = area.width * unit;
  if (![size, width, area.angle].every(Number.isFinite) || size <= 0 || width <= 0) return null;
  const diagonal = size / Math.sqrt(2);
  return <g transform={`translate(${area.x * scene.imageWidth} ${area.y * scene.imageHeight}) rotate(${area.angle})`} fill={area.color} fillOpacity=".2" stroke={area.color} strokeWidth={2 / scale} strokeDasharray={preview ? `${6 / scale} ${4 / scale}` : undefined}>
    {area.kind === 'circle' ? <circle r={size}/> : area.kind === 'cone' ? <path d={`M 0 0 L ${diagonal} ${-diagonal} A ${size} ${size} 0 0 1 ${diagonal} ${diagonal} Z`}/> : <rect y={-width / 2} width={size} height={width}/>}
    <circle r={3 / scale} fill={area.color} fillOpacity="1"/>
  </g>;
}
