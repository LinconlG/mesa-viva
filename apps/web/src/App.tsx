import { useEffect, useMemo, useRef, useState } from 'react';
import { attenuation, collidesWithWall, snapPoint, visibilityPolygon, type GridKind, type Point, type Segment } from '@domain/index';

type Player = { id: string; name: string; character: string; status: 'online' | 'offline' };
type JoinRequest = { id: string; name: string; createdAt: string };
type Campaign = {
  id: string; name: string; summary: string; roomOpen: boolean; inviteCode: string;
  players: Player[]; requests: JoinRequest[]; updatedAt: string;
};

const starterCampaign: Campaign = {
  id: 'vale-nebuloso', name: 'O Vale Nebuloso', summary: 'Uma fronteira antiga desperta sob as ruínas de Khar-Mor.',
  roomOpen: true, inviteCode: 'vale-7K9P', updatedAt: 'Agora',
  players: [
    { id: 'p1', name: 'Caio', character: 'Lysander', status: 'online' },
    { id: 'p2', name: 'Bia', character: 'Nimue', status: 'offline' }
  ],
  requests: [{ id: 'r1', name: 'Marina', createdAt: 'há 2 min' }]
};

function loadCampaigns(): Campaign[] {
  try {
    const stored = localStorage.getItem('mesa-viva-campaigns-v1');
    if (stored) return JSON.parse(stored) as Campaign[];
  } catch { /* use the reference campaign */ }
  return [starterCampaign];
}

function Logo() {
  return <div className="brand"><span>MV</span><div><strong>Mesa Viva</strong><small>RPG online</small></div></div>;
}

function Dashboard() {
  const [campaigns, setCampaigns] = useState<Campaign[]>(loadCampaigns);
  const [selectedId, setSelectedId] = useState(campaigns[0]?.id ?? '');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  const [toast, setToast] = useState('');
  const selected = campaigns.find(campaign => campaign.id === selectedId) ?? campaigns[0];

  useEffect(() => localStorage.setItem('mesa-viva-campaigns-v1', JSON.stringify(campaigns)), [campaigns]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function updateSelected(change: (campaign: Campaign) => Campaign) {
    setCampaigns(current => current.map(campaign => campaign.id === selected?.id ? change(campaign) : campaign));
  }

  function createNewCampaign(event: React.FormEvent) {
    event.preventDefault();
    if (campaigns.length >= 2 || name.trim().length < 3) return;
    const campaign: Campaign = {
      id: crypto.randomUUID(), name: name.trim(), summary: summary.trim() || 'Uma nova história pronta para ser preparada.',
      roomOpen: false, inviteCode: Math.random().toString(36).slice(2, 10), players: [], requests: [], updatedAt: 'Agora'
    };
    setCampaigns(current => [...current, campaign]);
    setSelectedId(campaign.id); setCreating(false); setName(''); setSummary(''); setToast('Campanha criada e salva');
  }

  function copyInvite() {
    const invite = `${window.location.origin}/entrar/${selected?.inviteCode}`;
    void navigator.clipboard?.writeText(invite);
    setToast('Link de convite copiado');
  }

  function approve(request: JoinRequest) {
    updateSelected(campaign => ({
      ...campaign,
      requests: campaign.requests.filter(item => item.id !== request.id),
      players: [...campaign.players, { id: crypto.randomUUID(), name: request.name, character: 'Personagem a definir', status: 'online' }]
    }));
    setToast(`${request.name} entrou na campanha`);
  }

  function simulateRequest() {
    if (!selected?.roomOpen) { setToast('Abra a sala antes de receber jogadores'); return; }
    const names = ['Rafael', 'Joana', 'Davi', 'Cecília'];
    const used = new Set([...(selected.requests.map(item => item.name)), ...(selected.players.map(item => item.name))]);
    const newName = names.find(item => !used.has(item)) ?? `Jogador ${selected.requests.length + 1}`;
    updateSelected(campaign => ({ ...campaign, requests: [...campaign.requests, { id: crypto.randomUUID(), name: newName, createdAt: 'agora' }] }));
    setToast('Nova solicitação recebida');
  }

  return <div className="dashboard">
    <section className="hero">
      <div><p className="eyebrow">Central do mestre</p><h1>Suas mesas,<br/><em>sempre prontas.</em></h1><p className="hero-copy">Organize campanhas independentes, abra a sala somente quando quiser e mantenha cada jogador ligado ao seu personagem.</p></div>
      <div className="stage-card"><span>ETAPA ATUAL</span><strong>02</strong><p>Campanhas e acesso</p><div><i /></div><small>Fundação concluída · persistência em construção</small></div>
    </section>

    <section className="campaign-layout">
      <aside className="campaign-rail">
        <div className="rail-heading"><div><p className="eyebrow">Campanhas</p><strong>{campaigns.length} de 2 espaços</strong></div><button disabled={campaigns.length >= 2} onClick={() => setCreating(true)} aria-label="Criar campanha">＋</button></div>
        <div className="capacity"><i style={{ width: `${campaigns.length * 50}%` }} /></div>
        {campaigns.map((campaign, index) => <button key={campaign.id} className={`campaign-card ${campaign.id === selected?.id ? 'selected' : ''}`} onClick={() => setSelectedId(campaign.id)}>
          <span className="campaign-number">0{index + 1}</span><div><strong>{campaign.name}</strong><small>{campaign.players.length} jogadores · {campaign.updatedAt}</small></div>{campaign.requests.length > 0 && <b>{campaign.requests.length}</b>}
        </button>)}
        {campaigns.length < 2 && <button className="empty-slot" onClick={() => setCreating(true)}><span>＋</span><strong>Novo mundo</strong><small>Um espaço ainda disponível</small></button>}
        <div className="rail-note"><span>●</span><p><strong>Salvamento automático</strong>Alterações ficam guardadas neste navegador e, na instalação própria, no SQLite.</p></div>
      </aside>

      {selected && <main className="campaign-detail">
        <div className="campaign-topline"><div><span className={`status-dot ${selected.roomOpen ? 'open' : ''}`} />{selected.roomOpen ? 'Sala aberta' : 'Sala fechada'}</div><button className="ghost-button">•••</button></div>
        <div className="campaign-title"><div><p className="eyebrow">Campanha ativa</p><h2>{selected.name}</h2><p>{selected.summary}</p></div><button className="primary-button" onClick={() => { updateSelected(campaign => ({ ...campaign, roomOpen: !campaign.roomOpen })); setToast(selected.roomOpen ? 'Sala fechada' : 'Sala aberta para jogadores'); }}>{selected.roomOpen ? 'Fechar sala' : 'Abrir sala'} <span>→</span></button></div>

        <div className="stat-grid"><article><span>JOGADORES</span><strong>{selected.players.length}<small> / 6</small></strong><p>{selected.players.filter(player => player.status === 'online').length} online agora</p></article><article><span>SOLICITAÇÕES</span><strong>{selected.requests.length}</strong><p>{selected.requests.length ? 'Aguardando sua decisão' : 'Nenhuma pendência'}</p></article><article><span>ÚLTIMO SALVAMENTO</span><strong className="saved">✓</strong><p>Estado sincronizado</p></article></div>

        <section className="invite-panel"><div><p className="eyebrow">Convite da sala</p><div className="invite-field"><code>{window.location.origin}/entrar/{selected.inviteCode}</code><button onClick={copyInvite}>Copiar link</button></div><small>O link não contém sua senha. Cada novo navegador ainda precisa de aprovação.</small></div><button className="test-request" onClick={simulateRequest}>Simular entrada</button></section>

        <div className="access-columns">
          <section><div className="section-heading"><div><p className="eyebrow">Aguardando aprovação</p><h3>Solicitações</h3></div><span>{selected.requests.length}</span></div>
            <div className="request-list">{selected.requests.length === 0 ? <div className="empty-state"><span>✓</span><p>Nenhuma solicitação pendente</p></div> : selected.requests.map(request => <article key={request.id}><div className="avatar pending">{request.name.slice(0, 2).toUpperCase()}</div><div><strong>{request.name}</strong><small>Solicitou entrada {request.createdAt}</small></div><button className="deny" onClick={() => updateSelected(campaign => ({ ...campaign, requests: campaign.requests.filter(item => item.id !== request.id) }))}>×</button><button className="approve" onClick={() => approve(request)}>Aprovar</button></article>)}</div>
          </section>
          <section><div className="section-heading"><div><p className="eyebrow">Acesso persistente</p><h3>Participantes</h3></div><span>{selected.players.length}</span></div>
            <div className="player-list">{selected.players.length === 0 ? <div className="empty-state"><span>◇</span><p>Os jogadores aprovados aparecerão aqui</p></div> : selected.players.map(player => <article key={player.id}><div className="avatar">{player.name.slice(0, 2).toUpperCase()}<i className={player.status}/></div><div><strong>{player.name}</strong><small>{player.character}</small></div><button title="Revogar acesso" onClick={() => { updateSelected(campaign => ({ ...campaign, players: campaign.players.filter(item => item.id !== player.id) })); setToast('Acesso revogado'); }}>Revogar</button></article>)}</div>
          </section>
        </div>
      </main>}
    </section>

    {creating && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setCreating(false); }}><form className="modal" onSubmit={createNewCampaign}><button type="button" className="modal-close" onClick={() => setCreating(false)}>×</button><p className="eyebrow">Novo mundo</p><h2>Criar campanha</h2><label>Nome da campanha<input autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="Ex.: Mar de Cinzas" maxLength={80}/></label><label>Resumo<textarea value={summary} onChange={event => setSummary(event.target.value)} placeholder="Uma frase para reconhecer esta aventura" maxLength={240}/></label><button className="primary-button" disabled={name.trim().length < 3}>Criar e continuar <span>→</span></button></form></div>}
    {toast && <div className="toast"><span>✓</span>{toast}</div>}
  </div>;
}

const gridOptions: Array<{ value: GridKind; label: string }> = [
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
      const bounds = canvas.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(bounds.width * dpr); canvas.height = Math.round(bounds.height * dpr);
      const context = canvas.getContext('2d')!; context.scale(dpr, dpr); context.clearRect(0, 0, bounds.width, bounds.height);
      if (kind === 'none') return;
      context.strokeStyle = 'rgba(231,205,137,.38)'; context.lineWidth = 1; context.beginPath();
      if (kind === 'square') {
        for (let x = .5; x <= bounds.width; x += 48) { context.moveTo(x, 0); context.lineTo(x, bounds.height); }
        for (let y = .5; y <= bounds.height; y += 48) { context.moveTo(0, y); context.lineTo(bounds.width, y); }
      } else {
        const radius = 28; const pointy = kind === 'hex-pointy'; const startAngle = pointy ? -Math.PI / 2 : 0;
        const xStep = pointy ? Math.sqrt(3) * radius : 1.5 * radius; const yStep = pointy ? 1.5 * radius : Math.sqrt(3) * radius;
        for (let column = -2; column < Math.ceil(bounds.width / xStep) + 4; column++) for (let row = -2; row < Math.ceil(bounds.height / yStep) + 4; row++) {
          const cx = column * xStep + (pointy && row % 2 ? xStep / 2 : 0); const cy = row * yStep + (!pointy && column % 2 ? yStep / 2 : 0);
          for (let side = 0; side < 6; side++) { const a = startAngle + side * Math.PI / 3; const b = startAngle + (side + 1) * Math.PI / 3; context.moveTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius); context.lineTo(cx + Math.cos(b) * radius, cy + Math.sin(b) * radius); }
        }
      }
      context.stroke();
    };
    const observer = new ResizeObserver(draw); observer.observe(canvas); draw(); return () => observer.disconnect();
  }, [kind]);
  return <canvas className="grid-canvas" ref={canvasRef} aria-hidden="true" />;
}

function VisibilityMask({ origin, obstacles, size }: { origin: Point; obstacles: readonly Segment[]; size: { width: number; height: number } }) {
  const points = useMemo(() => visibilityPolygon(origin, 225, obstacles, 240), [origin, obstacles]);
  const polygon = points.map(point => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join('L');
  return <svg className="visibility-layer" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" aria-hidden="true"><path className="visibility-fog" d={`M0 0H${size.width}V${size.height}H0Z M${polygon}Z`} fillRule="evenodd"/><polygon className="visibility-edge" points={points.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ')}/></svg>;
}

type AudioEngine = { context: AudioContext; nodes: AudioScheduledSourceNode[]; master: GainNode };

function Laboratory() {
  const board = useRef<HTMLDivElement>(null); const audio = useRef<AudioEngine | null>(null); const voiceTimer = useRef<number | null>(null); const voiceGain = useRef(.6);
  const [grid, setGrid] = useState<GridKind>('square'); const [position, setPosition] = useState<Point>({ x: 312, y: 312 }); const [boardSize, setBoardSize] = useState({ width: 1, height: 1 });
  const [doorOpen, setDoorOpen] = useState(false); const [distance, setDistance] = useState(9); const [audioEnabled, setAudioEnabled] = useState(false); const [voiceTestEnabled, setVoiceTestEnabled] = useState(false); const [audioVolume, setAudioVolume] = useState(35); const [collision, setCollision] = useState(false);
  const gain = useMemo(() => attenuation(distance, 3, 18), [distance]); const obstacles = useMemo<Segment[]>(() => doorOpen ? [upperWall, lowerWall] : [upperWall, doorSegment, lowerWall], [doorOpen]);
  useEffect(() => { voiceGain.current = gain; }, [gain]); useEffect(() => { setPosition(current => snapPoint(current, grid, 48)); }, [grid]);
  useEffect(() => { if (audio.current) audio.current.master.gain.setTargetAtTime(audioVolume / 100, audio.current.context.currentTime, .08); }, [audioVolume]);
  useEffect(() => { const observer = new ResizeObserver(entries => { const bounds = entries[0]?.contentRect; if (bounds) setBoardSize({ width: bounds.width, height: bounds.height }); }); if (board.current) observer.observe(board.current); return () => observer.disconnect(); }, []);
  useEffect(() => () => { audio.current?.nodes.forEach(node => node.stop()); void audio.current?.context.close(); if (voiceTimer.current) window.clearInterval(voiceTimer.current); window.speechSynthesis?.cancel(); }, []);

  function move(event: React.PointerEvent<HTMLButtonElement>) {
    event.currentTarget.setPointerCapture(event.pointerId); const start = position;
    const onMove = (native: PointerEvent) => { const rect = board.current!.getBoundingClientRect(); const raw = { x: Math.max(24, Math.min(rect.width - 24, native.clientX - rect.left)), y: Math.max(24, Math.min(rect.height - 24, native.clientY - rect.top)) }; const next = snapPoint(raw, grid, 48); if (obstacles.some(obstacle => collidesWithWall(start, next, obstacle, 22))) { setCollision(true); return; } setCollision(false); setPosition(next); };
    const stop = () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', stop);
  }
  async function toggleAudio() {
    if (audio.current) { audio.current.nodes.forEach(node => node.stop()); await audio.current.context.close(); audio.current = null; setAudioEnabled(false); return; }
    const context = new AudioContext(); await context.resume(); const master = context.createGain(); master.gain.value = audioVolume / 100; master.connect(context.destination);
    const filter = context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 620; const bedGain = context.createGain(); bedGain.gain.value = .18; bedGain.connect(filter).connect(master);
    const buffer = context.createBuffer(1, context.sampleRate * 4, context.sampleRate); const data = buffer.getChannelData(0); let brown = 0; for (let i = 0; i < data.length; i++) { brown = (brown + .02 * (Math.random() * 2 - 1)) / 1.02; data[i] = brown * 2.7; }
    const noise = context.createBufferSource(); noise.buffer = buffer; noise.loop = true; noise.connect(bedGain); const droneGain = context.createGain(); droneGain.gain.value = .055; droneGain.connect(master); const drone = context.createOscillator(); drone.frequency.value = 73.42; drone.connect(droneGain); noise.start(); drone.start(); audio.current = { context, master, nodes: [noise, drone] }; setAudioEnabled(true);
  }
  function speak(sampleGain = voiceGain.current) { if (!('speechSynthesis' in window)) return; window.speechSynthesis.cancel(); if (sampleGain <= 0) return; const sample = new SpeechSynthesisUtterance('Teste de voz do outro jogador. Você consegue me ouvir?'); sample.lang = 'pt-BR'; sample.volume = Math.max(.01, Math.min(1, sampleGain)); window.speechSynthesis.speak(sample); }
  function toggleVoice() { if (voiceTimer.current) { window.clearInterval(voiceTimer.current); voiceTimer.current = null; window.speechSynthesis.cancel(); setVoiceTestEnabled(false); } else { speak(); voiceTimer.current = window.setInterval(() => speak(), 3600); setVoiceTestEnabled(true); } }
  function changeDistance(value: number) { setDistance(value); voiceGain.current = attenuation(value, 3, 18); if (voiceTestEnabled) speak(voiceGain.current); }

  return <div className="lab-page"><section className="lab-heading"><div><p className="eyebrow">Laboratório técnico</p><h1>Grid, visão e áudio.</h1><p>As provas da fundação continuam disponíveis para regressão.</p></div><div className="lab-badge">ETAPA 0 <strong>6 / 8</strong></div></section><section className="workspace">
    <aside className="controls"><p className="eyebrow">Configuração da cena</p><h2>Ruínas de referência</h2><label>Layout do grid<select value={grid} onChange={event => setGrid(event.target.value as GridKind)}>{gridOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><button className={`door-control ${doorOpen ? 'open' : ''}`} onClick={() => setDoorOpen(open => !open)}>{doorOpen ? '◫ Fechar porta' : '▣ Abrir porta'}</button><label>Distância entre vozes <b>{distance} m</b><input type="range" min="0" max="24" value={distance} onChange={event => changeDistance(Number(event.target.value))}/></label><div className="meter"><span style={{ width: `${gain * 100}%` }} /></div><small>Voz recebida: {gain > 0 ? `${Math.round(gain * 100)}%` : 'fora de alcance'}</small><button className="voice-test" onClick={toggleVoice}>{voiceTestEnabled ? '■ Parar teste de voz' : '▶ Testar voz por distância'}</button><button onClick={toggleAudio}>{audioEnabled ? '■ Parar ambiente' : '▶ Ativar ambiente'}</button><label>Volume <b>{audioVolume}%</b><input type="range" min="0" max="100" value={audioVolume} onChange={event => setAudioVolume(Number(event.target.value))}/></label></aside>
    <div className="board" ref={board}><div className="chamber one"/><div className="chamber two"/><GridCanvas kind={grid}/><div className="wall-piece wall-upper"/><div className="wall-piece wall-lower"/><button className={`door-marker ${doorOpen ? 'open' : ''}`} onClick={() => setDoorOpen(open => !open)} aria-label="Alternar porta"/><VisibilityMask origin={position} obstacles={obstacles} size={boardSize}/><button className="token" style={{ left: position.x, top: position.y }} onPointerDown={move}>LY</button><div className={`collision ${collision ? 'show' : ''}`}>Caminho bloqueado</div></div>
    <aside className="checks"><p className="eyebrow">Critérios</p><ul>{['Quatro modos de grid','Colisão por caminho','Áudio e distância','Campo de visão','Parede e porta','Névoa opaca'].map(item => <li className="done" key={item}><i/> {item}</li>)}<li><i/> Voz entre redes externas</li><li><i/> Métricas na VM alvo</li></ul></aside>
  </section></div>;
}

export function App() {
  const [view, setView] = useState<'campaigns' | 'lab'>('campaigns');
  return <div className="shell"><header><Logo/><nav><button className={view === 'campaigns' ? 'active' : ''} onClick={() => setView('campaigns')}>Campanhas</button><button className={view === 'lab' ? 'active' : ''} onClick={() => setView('lab')}>Laboratório</button></nav><div className="profile"><span>LM</span><div><strong>Mestre</strong><small>Administrador</small></div></div></header>{view === 'campaigns' ? <Dashboard/> : <Laboratory/>}<footer><span>React + TypeScript + Vite</span><span>Fastify + Socket.IO + SQLite</span><span>Docker Compose + Caddy</span></footer></div>;
}
