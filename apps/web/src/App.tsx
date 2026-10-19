import { useEffect, useMemo, useRef, useState } from 'react';
import { attenuation, collidesWithWall, snapPoint, visibilityPolygon, type GridKind, type Point, type Segment } from '@domain/index';

const gridOptions: Array<{value: GridKind; label: string}> = [
  { value: 'square', label: 'Quadrado' }, { value: 'hex-pointy', label: 'Hex vertical' },
  { value: 'hex-flat', label: 'Hex horizontal' }, { value: 'none', label: 'Sem grid' }
];
const upperWall: Segment = { a: { x: 420, y: 130 }, b: { x: 420, y: 270 } };
const doorSegment: Segment = { a: { x: 420, y: 270 }, b: { x: 420, y: 350 } };
const lowerWall: Segment = { a: { x: 420, y: 350 }, b: { x: 420, y: 460 } };

function GridCanvas({ kind }: { kind: GridKind }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current!;
    const draw = () => {
      const bounds = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(bounds.width * dpr);
      canvas.height = Math.round(bounds.height * dpr);
      const context = canvas.getContext('2d')!;
      context.scale(dpr, dpr);
      context.clearRect(0, 0, bounds.width, bounds.height);
      if (kind === 'none') return;
      context.strokeStyle = 'rgba(231, 205, 137, .38)';
      context.lineWidth = 1;
      context.beginPath();
      if (kind === 'square') {
        for (let x = 0.5; x <= bounds.width; x += 48) { context.moveTo(x, 0); context.lineTo(x, bounds.height); }
        for (let y = 0.5; y <= bounds.height; y += 48) { context.moveTo(0, y); context.lineTo(bounds.width, y); }
      } else {
        const radius = 28;
        const pointy = kind === 'hex-pointy';
        const startAngle = pointy ? -Math.PI / 2 : 0;
        const xStep = pointy ? Math.sqrt(3) * radius : 1.5 * radius;
        const yStep = pointy ? 1.5 * radius : Math.sqrt(3) * radius;
        const columns = Math.ceil(bounds.width / xStep) + 4;
        const rows = Math.ceil(bounds.height / yStep) + 4;
        for (let column = -2; column < columns; column++) {
          for (let row = -2; row < rows; row++) {
            const cx = column * xStep + (pointy && row % 2 ? xStep / 2 : 0);
            const cy = row * yStep + (!pointy && column % 2 ? yStep / 2 : 0);
            for (let side = 0; side < 6; side++) {
              const a = startAngle + side * Math.PI / 3;
              const b = startAngle + (side + 1) * Math.PI / 3;
              context.moveTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
              context.lineTo(cx + Math.cos(b) * radius, cy + Math.sin(b) * radius);
            }
          }
        }
      }
      context.stroke();
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [kind]);
  return <canvas className="grid-canvas" ref={canvasRef} aria-hidden="true" />;
}

function VisibilityMask({ origin, obstacles, size }: { origin: Point; obstacles: readonly Segment[]; size: {width: number; height: number} }) {
  const points = useMemo(() => visibilityPolygon(origin, 225, obstacles, 240), [origin, obstacles]);
  const polygon = points.map(point => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join('L');
  const path = `M0 0H${size.width}V${size.height}H0Z M${polygon}Z`;
  const outline = points.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
  return <svg className="visibility-layer" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-hidden="true"><path className="visibility-fog" d={path} fillRule="evenodd"/><polygon className="visibility-edge" points={outline}/></svg>;
}

type AudioEngine = { context: AudioContext; nodes: AudioScheduledSourceNode[]; master: GainNode };

export function App() {
  const board = useRef<HTMLDivElement>(null);
  const audio = useRef<AudioEngine | null>(null);
  const voiceTimer = useRef<number | null>(null);
  const voiceGain = useRef(.6);
  const [grid, setGrid] = useState<GridKind>('square');
  const [position, setPosition] = useState<Point>({ x: 312, y: 312 });
  const [boardSize, setBoardSize] = useState({width: 1, height: 1});
  const [doorOpen, setDoorOpen] = useState(false);
  const [distance, setDistance] = useState(9);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [voiceTestEnabled, setVoiceTestEnabled] = useState(false);
  const [audioVolume, setAudioVolume] = useState(35);
  const [collision, setCollision] = useState(false);
  const [health, setHealth] = useState<'carregando'|'ok'|'offline'>('carregando');
  const gain = useMemo(() => attenuation(distance, 3, 18), [distance]);
  const obstacles = useMemo<Segment[]>(() => doorOpen ? [upperWall, lowerWall] : [upperWall, doorSegment, lowerWall], [doorOpen]);

  useEffect(() => { fetch('/api/health').then(r => r.ok ? setHealth('ok') : setHealth('offline')).catch(() => setHealth('offline')); }, []);
  useEffect(() => { voiceGain.current = gain; }, [gain]);
  useEffect(() => { setPosition(current => snapPoint(current, grid, 48)); }, [grid]);
  useEffect(() => { if (audio.current) audio.current.master.gain.setTargetAtTime(audioVolume / 100, audio.current.context.currentTime, .08); }, [audioVolume]);
  useEffect(() => { const observer = new ResizeObserver(entries => { const bounds = entries[0]?.contentRect; if (bounds) setBoardSize({width: bounds.width, height: bounds.height}); }); if (board.current) observer.observe(board.current); return () => observer.disconnect(); }, []);
  useEffect(() => () => { audio.current?.nodes.forEach(node => node.stop()); void audio.current?.context.close(); if (voiceTimer.current) window.clearInterval(voiceTimer.current); window.speechSynthesis?.cancel(); }, []);

  function move(event: React.PointerEvent<HTMLButtonElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = position;
    const onMove = (native: PointerEvent) => {
      const rect = board.current!.getBoundingClientRect();
      const raw = { x: Math.max(24, Math.min(rect.width - 24, native.clientX - rect.left)), y: Math.max(24, Math.min(rect.height - 24, native.clientY - rect.top)) };
      const next = snapPoint(raw, grid, 48);
      if (obstacles.some(obstacle => collidesWithWall(start, next, obstacle, 22))) { setCollision(true); return; }
      setCollision(false); setPosition(next);
    };
    const stop = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', stop);
  }

  async function toggleAudio() {
    if (audio.current) {
      audio.current.nodes.forEach(node => node.stop());
      await audio.current.context.close();
      audio.current = null;
      setAudioEnabled(false);
      return;
    }
    const context = new AudioContext();
    await context.resume();
    const master = context.createGain();
    master.gain.value = audioVolume / 100;
    master.connect(context.destination);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 620; filter.Q.value = .65;
    const bedGain = context.createGain(); bedGain.gain.value = .18; bedGain.connect(filter).connect(master);
    const noiseBuffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    let brown = 0;
    for (let index = 0; index < data.length; index++) { const white = Math.random() * 2 - 1; brown = (brown + .02 * white) / 1.02; data[index] = brown * 2.7; }
    const noise = context.createBufferSource(); noise.buffer = noiseBuffer; noise.loop = true; noise.connect(bedGain);
    const droneGain = context.createGain(); droneGain.gain.value = .055; droneGain.connect(master);
    const drone = context.createOscillator(); drone.type = 'sine'; drone.frequency.value = 73.42; drone.connect(droneGain);
    const shimmerGain = context.createGain(); shimmerGain.gain.value = .018; shimmerGain.connect(master);
    const shimmer = context.createOscillator(); shimmer.type = 'sine'; shimmer.frequency.value = 146.83; shimmer.connect(shimmerGain);
    noise.start(); drone.start(); shimmer.start();
    audio.current = { context, master, nodes: [noise, drone, shimmer] };
    setAudioEnabled(true);
  }

  function speakVoiceSample(sampleGain = voiceGain.current) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    if (sampleGain <= 0) return;
    const sample = new SpeechSynthesisUtterance('Teste de voz do outro jogador. Você consegue me ouvir?');
    sample.lang = 'pt-BR';
    sample.rate = .92;
    sample.pitch = .86;
    sample.volume = Math.max(.01, Math.min(1, sampleGain));
    window.speechSynthesis.speak(sample);
  }

  function toggleVoiceTest() {
    if (voiceTimer.current) {
      window.clearInterval(voiceTimer.current);
      voiceTimer.current = null;
      window.speechSynthesis.cancel();
      setVoiceTestEnabled(false);
      return;
    }
    speakVoiceSample();
    voiceTimer.current = window.setInterval(() => speakVoiceSample(), 3600);
    setVoiceTestEnabled(true);
  }

  function changeDistance(value: number) {
    setDistance(value);
    voiceGain.current = attenuation(value, 3, 18);
    if (voiceTestEnabled) speakVoiceSample(voiceGain.current);
  }

  return <main className="shell">
    <header><div className="brand"><span>MV</span><div><strong>Mesa Viva</strong><small>Etapa 0 · Fundação</small></div></div><div className={`health ${health}`}><i /> API {health}</div></header>
    <section className="intro"><div><p className="eyebrow">Prova técnica 01</p><h1>Grid, colisão e áudio<br/><em>antes da aventura.</em></h1><p>Este laboratório exercita os riscos técnicos definidos no plano. Ele ainda não é a mesa completa.</p></div><div className="milestone"><span>Marco atual</span><strong>01 / 10</strong><div><i /></div><small>Fundação em andamento</small></div></section>
    <section className="workspace">
      <aside className="controls"><p className="eyebrow">Configuração da cena</p><h2>Ruínas de referência</h2><label>Layout do grid<select value={grid} onChange={e => setGrid(e.target.value as GridKind)}>{gridOptions.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label><button className={`door-control ${doorOpen?'open':''}`} onClick={()=>setDoorOpen(open=>!open)}>{doorOpen?'◫ Fechar porta':'▣ Abrir porta'}</button><small className="door-status">A porta {doorOpen?'libera visão e movimento.':'bloqueia visão e movimento.'}</small><label>Distância entre vozes <b>{distance} m</b><input type="range" min="0" max="24" value={distance} onChange={e=>changeDistance(Number(e.target.value))}/></label><div className="meter"><span style={{width:`${gain*100}%`}} /></div><small>Voz recebida: {gain > 0 ? `${Math.round(gain*100)}%` : 'fora de alcance'}</small><button className={`voice-test ${voiceTestEnabled?'enabled':''}`} onClick={toggleVoiceTest}>{voiceTestEnabled?'■ Parar teste de voz':'▶ Testar voz por distância'}</button><button className={audioEnabled?'enabled':''} onClick={toggleAudio}>{audioEnabled?'■ Parar ambiente':'▶ Ativar ambiente'}</button><label className="volume-control">Volume do ambiente <b>{audioVolume}%</b><input type="range" min="0" max="100" value={audioVolume} onChange={e=>setAudioVolume(Number(e.target.value))}/></label><div className="legend"><span><i className="gold"/> Token arrastável</span><span><i className="red"/> Parede/porta fechada</span><span><i className="mist"/> Campo de visão calculado</span></div></aside>
      <div className="board" ref={board}><div className="chamber one"/><div className="chamber two"/><GridCanvas kind={grid}/><div className="wall-piece wall-upper"/><div className="wall-piece wall-lower"/><button className={`door-marker ${doorOpen?'open':''}`} onClick={()=>setDoorOpen(open=>!open)} aria-label={doorOpen?'Fechar porta no mapa':'Abrir porta no mapa'} title="Clique para abrir ou fechar a porta"/><VisibilityMask origin={position} obstacles={obstacles} size={boardSize}/><button className="token" style={{left:position.x,top:position.y}} onPointerDown={move} aria-label="Mover token">LY</button><div className={`collision ${collision?'show':''}`}>Caminho bloqueado</div><div className="coordinates">x {Math.round(position.x)} · y {Math.round(position.y)} · porta {doorOpen?'aberta':'fechada'}</div></div>
      <aside className="checks"><p className="eyebrow">Critérios da etapa</p><ul><li className="done"><i/> Quatro modos de grid</li><li className="done"><i/> Colisão por caminho e raio</li><li className="done"><i/> Áudio e distância de voz</li><li className="done"><i/> Campo de visão por raios</li><li className="done"><i/> Parede bloqueia visão</li><li className="done"><i/> Porta altera visão e colisão</li><li><i/> Voz entre redes externas</li><li><i/> Métricas na VM alvo</li></ul><div className="note"><strong>Próxima prova</strong><span>LiveKit entre duas redes externas e medição na máquina de destino.</span></div></aside>
    </section>
    <footer><span>React + TypeScript + Vite</span><span>Fastify + Socket.IO + SQLite</span><span>Docker Compose + Caddy</span></footer>
  </main>;
}
