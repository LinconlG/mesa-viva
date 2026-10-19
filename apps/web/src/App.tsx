import { useEffect, useMemo, useRef, useState } from 'react';
import { attenuation, collidesWithWall, snapPoint, type GridKind, type Point } from '@domain/index';

const gridOptions: Array<{value: GridKind; label: string}> = [
  { value: 'square', label: 'Quadrado' }, { value: 'hex-pointy', label: 'Hex vertical' },
  { value: 'hex-flat', label: 'Hex horizontal' }, { value: 'none', label: 'Sem grid' }
];
const wall = { a: { x: 420, y: 130 }, b: { x: 420, y: 460 } };

export function App() {
  const board = useRef<HTMLDivElement>(null);
  const [grid, setGrid] = useState<GridKind>('square');
  const [position, setPosition] = useState<Point>({ x: 250, y: 290 });
  const [distance, setDistance] = useState(9);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [collision, setCollision] = useState(false);
  const [health, setHealth] = useState<'carregando'|'ok'|'offline'>('carregando');
  const gain = useMemo(() => attenuation(distance, 3, 18), [distance]);

  useEffect(() => { fetch('/api/health').then(r => r.ok ? setHealth('ok') : setHealth('offline')).catch(() => setHealth('offline')); }, []);
  function move(event: React.PointerEvent<HTMLButtonElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = position;
    const onMove = (native: PointerEvent) => {
      const rect = board.current!.getBoundingClientRect();
      const raw = { x: Math.max(24, Math.min(rect.width - 24, native.clientX - rect.left)), y: Math.max(24, Math.min(rect.height - 24, native.clientY - rect.top)) };
      const next = snapPoint(raw, grid, 48);
      if (collidesWithWall(start, next, wall, 22)) { setCollision(true); return; }
      setCollision(false); setPosition(next);
    };
    const stop = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', stop);
  }
  async function enableAudio() {
    const context = new AudioContext(); const oscillator = context.createOscillator(); const volume = context.createGain();
    oscillator.type = 'sine'; oscillator.frequency.value = 220; volume.gain.value = .035; oscillator.connect(volume).connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + .18); setAudioEnabled(true);
  }
  return <main className="shell">
    <header><div className="brand"><span>MV</span><div><strong>Mesa Viva</strong><small>Etapa 0 · Fundação</small></div></div><div className={`health ${health}`}><i /> API {health}</div></header>
    <section className="intro"><div><p className="eyebrow">Prova técnica 01</p><h1>Grid, colisão e áudio<br/><em>antes da aventura.</em></h1><p>Este laboratório exercita os riscos técnicos definidos no plano. Ele ainda não é a mesa completa.</p></div><div className="milestone"><span>Marco atual</span><strong>01 / 10</strong><div><i /></div><small>Fundação em andamento</small></div></section>
    <section className="workspace">
      <aside className="controls"><p className="eyebrow">Configuração da cena</p><h2>Ruínas de referência</h2><label>Layout do grid<select value={grid} onChange={e => setGrid(e.target.value as GridKind)}>{gridOptions.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label><label>Distância entre vozes <b>{distance} m</b><input type="range" min="0" max="24" value={distance} onChange={e=>setDistance(Number(e.target.value))}/></label><div className="meter"><span style={{width:`${gain*100}%`}} /></div><small>Ganho calculado: {Math.round(gain*100)}%</small><button className={audioEnabled?'enabled':''} onClick={enableAudio}>{audioEnabled?'✓ Áudio ativado':'▶ Ativar áudio'}</button><div className="legend"><span><i className="gold"/> Token arrastável</span><span><i className="red"/> Parede com colisão</span><span><i className="mist"/> Alcance de visão</span></div></aside>
      <div className={`board ${grid}`} ref={board}><div className="chamber one"/><div className="chamber two"/><div className="wall"/><div className="vision" style={{left:position.x,top:position.y}}/><button className="token" style={{left:position.x,top:position.y}} onPointerDown={move} aria-label="Mover token">LY</button><div className={`collision ${collision?'show':''}`}>Caminho bloqueado</div><div className="coordinates">x {Math.round(position.x)} · y {Math.round(position.y)}</div></div>
      <aside className="checks"><p className="eyebrow">Critérios da etapa</p><ul><li className="done"><i/> Monorepo e versões fixadas</li><li className="done"><i/> Quatro modos de grid</li><li className="done"><i/> Colisão por caminho e raio</li><li className="done"><i/> Áudio após interação</li><li><i/> Visão com obstáculos</li><li><i/> Voz entre redes externas</li><li><i/> Métricas na VM alvo</li></ul><div className="note"><strong>Próxima prova</strong><span>PixiJS, campo de visão e teste externo do LiveKit.</span></div></aside>
    </section>
    <footer><span>React + TypeScript + Vite</span><span>Fastify + Socket.IO + SQLite</span><span>Docker Compose + Caddy</span></footer>
  </main>;
}
