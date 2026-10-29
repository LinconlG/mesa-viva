import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { ParticipantSession, SceneSummary, SceneTokenSummary, TokenMoveRequest, CombatState } from '@mesa-viva/protocol';
import { ApiError, api, errorMessage } from './api';
import { CampaignsScreen } from './CampaignsScreen';
import { Laboratory } from './Laboratory';
import { SceneWorkspace } from './SceneWorkspace';
import { SceneViewport } from './SceneViewport';
import { DicePanel } from './DicePanel';
import { ChatPanel } from './ChatPanel';
import { SoundPanel } from './SoundPanel';
import { VoicePanel } from './VoicePanel';
import { TableWindow } from './TableWindow';
import { CombatPanel } from './CombatPanel';
import { CharacterSheetDialog } from './CharacterSheetDialog';
import './player-workspace.css';

type BootState = 'loading' | 'demo' | 'setup' | 'login' | 'admin' | 'guest' | 'join';

function Logo() {
  return <div className="brand"><span>MV</span><div><strong>Mesa Viva</strong><small>RPG online</small></div></div>;
}

function AuthShell({ eyebrow, title, copy, children }: { eyebrow: string; title: string; copy: string; children: React.ReactNode }) {
  return <div className="auth-page">
    <section className="auth-card">
      <p className="eyebrow">{eyebrow}</p>
      <h1>{title}</h1>
      <p>{copy}</p>
      {children}
    </section>
  </div>;
}

function SetupScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirmation) { setError('As senhas não coincidem.'); return; }
    setBusy(true);
    try {
      await api('/api/admin/setup', { method: 'POST', body: JSON.stringify({ password }) });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return <AuthShell eyebrow="Primeiro acesso" title="Proteja sua mesa." copy="Escolha a senha administrativa do mestre. Ela é armazenada apenas como hash scrypt e nunca aparece nos convites.">
    <form onSubmit={submit}>
      <label>Senha administrativa<input type="password" autoFocus required minLength={10} value={password} onChange={event => setPassword(event.target.value)} placeholder="Pelo menos 10 caracteres"/></label>
      <label>Confirme a senha<input type="password" required minLength={10} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></label>
      {error && <p className="form-error">{error}</p>}
      <button className="primary-button" disabled={busy || password.length < 10}>{busy ? 'Configurando...' : 'Configurar mesa'} <span>→</span></button>
    </form>
  </AuthShell>;
}

function LoginScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return <AuthShell eyebrow="Administração" title="Bem-vindo de volta." copy="Entre como mestre para preparar campanhas, aprovar jogadores e acompanhar a presença da mesa.">
    <form onSubmit={submit}>
      <label>Senha administrativa<input type="password" autoFocus required value={password} onChange={event => setPassword(event.target.value)}/></label>
      {error && <p className="form-error">{error}</p>}
      <button className="primary-button" disabled={busy || !password}>{busy ? 'Entrando...' : 'Entrar como mestre'} <span>→</span></button>
    </form>
    <p className="auth-footnote">Jogador? Abra o link de convite enviado pelo mestre para solicitar entrada.</p>
  </AuthShell>;
}

type PendingClaim = { inviteCode: string; requestId: string; claimCode: string; displayName: string };

function JoinScreen({ inviteCode }: { inviteCode: string }) {
  const [preview, setPreview] = useState<{ campaignName: string; roomOpen: boolean } | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [claim, setClaim] = useState<PendingClaim | null>(null);
  const [status, setStatus] = useState<'loading' | 'form' | 'pending' | 'approved' | 'rejected' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api<{ campaignName: string; roomOpen: boolean }>(`/api/join/${encodeURIComponent(inviteCode)}`)
      .then(result => {
        if (!active) return;
        setPreview(result);
        try {
          const stored = JSON.parse(localStorage.getItem('mesa-viva-pending-claim') ?? 'null') as PendingClaim | null;
          if (stored && stored.inviteCode === inviteCode) {
            setClaim(stored);
            setDisplayName(stored.displayName);
            setStatus('pending');
            return;
          }
        } catch { /* start a new request */ }
        setStatus('form');
      })
      .catch(caught => { if (active) { setError(errorMessage(caught)); setStatus('error'); } });
    return () => { active = false; };
  }, [inviteCode]);

  useEffect(() => {
    if (status !== 'pending' || !claim) return;
    let active = true;
    const check = async () => {
      try {
        const result = await api<{ status: 'pending' | 'approved' }>(`/api/join-requests/${claim.requestId}/claim`, { method: 'POST', body: JSON.stringify({ claimCode: claim.claimCode }) });
        if (!active) return;
        if (result.status === 'approved') {
          localStorage.removeItem('mesa-viva-pending-claim');
          setStatus('approved');
        }
      } catch (caught) {
        if (!active) return;
        if (caught instanceof ApiError && caught.code === 'request_unavailable') {
          localStorage.removeItem('mesa-viva-pending-claim');
          setStatus('rejected');
        }
      }
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [status, claim]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (displayName.trim().length < 2) return;
    setBusy(true);
    try {
      const result = await api<{ id: string; claimCode: string }>(`/api/join/${encodeURIComponent(inviteCode)}`, { method: 'POST', body: JSON.stringify({ displayName: displayName.trim() }) });
      const pending = { inviteCode, requestId: result.id, claimCode: result.claimCode, displayName: displayName.trim() };
      localStorage.setItem('mesa-viva-pending-claim', JSON.stringify(pending));
      setClaim(pending);
      setStatus('pending');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  if (status === 'loading') return <AuthShell eyebrow="Convite" title="Abrindo a sala..." copy="Verificando o link de convite."><div className="loading-line"/></AuthShell>;
  if (status === 'error') return <AuthShell eyebrow="Convite" title="Link indisponível." copy={error}><a className="primary-button auth-action" href="/">Voltar ao início</a></AuthShell>;
  if (status === 'approved') return <AuthShell eyebrow="Entrada aprovada" title={`Bem-vindo, ${claim?.displayName ?? 'jogador'}.`} copy={`O mestre aprovou sua entrada em ${preview?.campaignName ?? 'Mesa Viva'}. Sua sessão está salva neste navegador.`}><button className="primary-button" onClick={() => window.location.assign('/')}>Entrar na mesa <span>→</span></button></AuthShell>;
  if (status === 'rejected') return <AuthShell eyebrow="Solicitação encerrada" title="Entrada não aprovada." copy={`O mestre recusou ou revogou esta solicitação para ${preview?.campaignName ?? 'a campanha'}. Peça um novo convite se precisar tentar novamente.`}><a className="primary-button auth-action" href="/">Voltar ao início</a></AuthShell>;
  if (status === 'pending') return <AuthShell eyebrow="Aguardando o mestre" title="Solicitação enviada." copy={`${claim?.displayName ?? 'Seu nome'} pediu entrada em ${preview?.campaignName ?? 'Mesa Viva'}. Esta página avisa assim que o mestre aprovar.`}><div className="pending-pulse"><i/> Aguardando aprovação</div>{!preview?.roomOpen && <p className="form-note">A sala está fechada no momento; a solicitação será analisada quando o mestre abrir.</p>}</AuthShell>;

  if (!preview?.roomOpen) return <AuthShell eyebrow="Sala fechada" title={preview?.campaignName ?? 'Mesa Viva'} copy="O mestre ainda não abriu esta sala. Guarde o link e tente novamente quando a mesa estiver pronta."><div className="pending-pulse"><i/> Aguardando abertura</div></AuthShell>;

  return <AuthShell eyebrow="Convite da sala" title={preview.campaignName} copy="Informe seu nome para solicitar entrada. O mestre precisa aprovar este navegador antes de liberar personagens.">
    <form onSubmit={submit}>
      <label>Seu nome<input autoFocus required minLength={2} maxLength={40} value={displayName} onChange={event => setDisplayName(event.target.value)} placeholder="Como o mestre conhece você"/></label>
      {error && <p className="form-error">{error}</p>}
      <button className="primary-button" disabled={busy || displayName.trim().length < 2}>{busy ? 'Enviando...' : 'Solicitar entrada'} <span>→</span></button>
    </form>
  </AuthShell>;
}

const playerTools = [
  ['scene', '▧', 'Cena'], ['characters', '✦', 'Ficha'], ['dice', '⚄', 'Dados'],
  ['chat', '☏', 'Chat'], ['combat', '⚔', 'Combate'], ['sounds', '♫', 'Sons'],
  ['voice', '♬', 'Voz'],
] as const;
type PlayerPanel = typeof playerTools[number][0];

function GuestScreen({ session, onLogout }: { session: ParticipantSession; onLogout: () => void }) {
  const sceneSectionRef = useRef<HTMLElement>(null);
  const [online, setOnline] = useState(false);
  const [onlineCount, setOnlineCount] = useState(1);
  const [activeScene, setActiveScene] = useState<SceneSummary | null>(null);
  const [tokenMessage, setTokenMessage] = useState('');
  const [combat, setCombat] = useState<CombatState | null>(null);
  const [pendingMove, setPendingMove] = useState<{ tokenId: string; request: TokenMoveRequest } | null>(null);
  const [sceneFullscreen, setSceneFullscreen] = useState(false);
  const [activePanel, setActivePanel] = useState<PlayerPanel | null>('scene');
  const [pointerMode, setPointerMode] = useState<'pan' | 'select'>('pan');
  const [sheetOpen, setSheetOpen] = useState(true);
  const [editingCharacter, setEditingCharacter] = useState<ParticipantSession['characters'][number] | null>(null);

  useEffect(() => {
    document.body.classList.add('player-table-open');
    return () => document.body.classList.remove('player-table-open');
  }, []);

  function openSheet(character: ParticipantSession['characters'][number]) {
    if (editingCharacter && editingCharacter.id !== character.id && !window.confirm('Trocar de ficha? Salve alterações pendentes antes de trocar.')) return;
    setEditingCharacter(character); setSheetOpen(true);
  }

  useEffect(() => {
    if (editingCharacter && !session.characters.some(character => character.id === editingCharacter.id)) setEditingCharacter(null);
  }, [session.characters, editingCharacter]);

  useEffect(() => {
    const updateFullscreen = () => setSceneFullscreen(document.fullscreenElement === sceneSectionRef.current);
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () => document.removeEventListener('fullscreenchange', updateFullscreen);
  }, []);

  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('connect', () => setOnline(true));
    socket.on('disconnect', reason => {
      setOnline(false);
      if (reason === 'io server disconnect') onLogout();
    });
    socket.on('campaign:presence', payload => { if (payload.campaignId === session.campaignId) setOnlineCount(payload.onlineParticipantIds.length); });
    socket.on('scene:active', scene => { if (!scene || scene.campaignId === session.campaignId) setActiveScene(scene); });
    socket.on('combat:state', state => setCombat(current => current && current.sceneId === state.sceneId && current.revision > state.revision ? current : state));
    socket.on('scene:tokens', payload => {
      setActiveScene(current => !current || current.id !== payload.sceneId ? current : { ...current, tokens: payload.tokens });
    });
    return () => { socket.disconnect(); };
  }, [session.campaignId]);

  async function movePlayerToken(tokenId: string, x: number, y: number, request: TokenMoveRequest) {
    if (request.phase === 'commit') setPendingMove({ tokenId, request });
    try {
      const result = await api<{ token: SceneTokenSummary; distance: number; cost: number; remaining: number | null }>(`/api/tokens/${tokenId}/move`, { method: 'PUT', body: JSON.stringify(request) });
      setActiveScene(current => !current || current.id !== result.token.sceneId ? current : { ...current, tokens: current.tokens.map(item => item.id === result.token.id ? result.token : item) });
      if (request.phase === 'commit') setPendingMove(null);
      const meters = (value: number) => Number(value.toFixed(2)).toLocaleString('pt-BR');
      setTokenMessage(request.phase === 'cancel' ? '' : `${request.phase === 'preview' ? 'Prévia' : 'Movimento confirmado'}: ${meters(result.distance)} m${result.cost !== result.distance ? ` · custo ${meters(result.cost)} m` : ''}${result.remaining === null ? '' : ` · restante ${meters(result.remaining)} m`}`);
      return true;
    } catch (error) {
      if (request.phase === 'commit' && error instanceof ApiError && error.status < 500 && error.code !== 'invalid_response') setPendingMove(null);
      setTokenMessage(errorMessage(error));
      return false;
    }
  }

  async function changeObserver(tokenId: string) {
    try {
      const result = await api<{ scene: SceneSummary | null }>('/api/session/observer', { method: 'PUT', body: JSON.stringify({ tokenId }) });
      setActiveScene(result.scene); setTokenMessage('');
    } catch (error) { setTokenMessage(errorMessage(error)); }
  }

  async function toggleSceneFullscreen() {
    try {
      if (document.fullscreenElement === sceneSectionRef.current) await document.exitFullscreen();
      else {
        if (document.fullscreenElement) await document.exitFullscreen();
        await sceneSectionRef.current?.requestFullscreen();
      }
    } catch {
      setTokenMessage('Não foi possível abrir a cena em tela cheia neste navegador.');
    }
  }

  useEffect(() => {
    let current = true;
    api<{ scene: SceneSummary | null }>('/api/session/scene').then(result => { if (current) setActiveScene(result.scene); }).catch(() => { /* socket will retry the state */ });
    return () => { current = false; };
  }, [session.campaignId]);

  return <section ref={sceneSectionRef} className={'player-workspace' + (activePanel ? '' : ' panel-collapsed')} aria-label="Mesa do jogador">
    <nav className="player-toolrail" aria-label="Opções do jogador">
      <button type="button" className="player-pointer-toggle" onClick={() => setPointerMode(current => current === 'pan' ? 'select' : 'pan')} title={pointerMode === 'pan' ? 'Mão ativa · alternar para cursor' : 'Cursor ativo · alternar para mão'} aria-label={pointerMode === 'pan' ? 'Mão ativa. Alternar para cursor' : 'Cursor ativo. Alternar para mão'}><span aria-hidden="true">{pointerMode === 'pan' ? '✋' : '➤'}</span><small>{pointerMode === 'pan' ? 'Mão' : 'Cursor'}</small></button>
      {playerTools.map(([id, icon, label]) => <button type="button" key={id} className={activePanel === id ? 'active' : ''} aria-pressed={activePanel === id} aria-controls={`player-panel-${id}`} onClick={() => setActivePanel(current => current === id ? null : id)} title={label}><span aria-hidden="true">{icon}</span><small>{label}</small></button>)}
      <div className="player-toolrail-bottom"><button type="button" onClick={() => void toggleSceneFullscreen()} title={sceneFullscreen ? 'Sair da tela cheia' : 'Tela cheia'} aria-label={sceneFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}><span aria-hidden="true">⛶</span><small>Tela cheia</small></button><button type="button" onClick={onLogout} title="Sair da sessão"><span aria-hidden="true">↪</span><small>Sair</small></button></div>
    </nav>
    <main className="player-scene" aria-label={activeScene?.name ?? 'Cena em exibição'}>
      {activeScene?.imageName ? <SceneViewport key={activeScene.id} scene={activeScene} imageUrl={`/api/session/scene/image?v=${encodeURIComponent(activeScene.updatedAt)}`} storageKey={`mesa-viva-camera-player-${session.participantId}-${activeScene.id}`} className="player-map" panEnabled={pointerMode === 'pan'} tokens={activeScene.tokens} movableTokenIds={activeScene.tokens.filter(token => token.controllerId === session.participantId && !token.hidden && !token.locked && !pendingMove && (combat?.sceneId !== activeScene.id || (!combat.movementPaused && (!combat.enabled || (!combat.paused && combat.currentTokenId === token.id && (combat.entries.find(entry => entry.tokenId === token.id)?.movement?.budget ?? 0) > (combat.entries.find(entry => entry.tokenId === token.id)?.movement?.spent ?? 0)))))).map(token => token.id)} tokenImageUrl={token => `/api/session/tokens/${token.id}/image`} onMoveToken={movePlayerToken}/> : <div className="empty-state tall"><span>▧</span><p>{activeScene ? 'A cena ativa ainda não possui imagem de mapa.' : 'O mestre ainda não ativou uma cena.'}</p></div>}
      {(tokenMessage || pendingMove) && <div className="player-scene-feedback" role="status">{tokenMessage && <p>{tokenMessage}</p>}{pendingMove && <button type="button" onClick={() => { const point = pendingMove.request.path.at(-1) ?? pendingMove.request.origin; void movePlayerToken(pendingMove.tokenId, point.x, point.y, pendingMove.request); }}>Confirmar movimento pendente (sem gastar novamente)</button>}{tokenMessage && <button type="button" className="player-feedback-dismiss" aria-label="Dispensar aviso de movimento" onClick={() => setTokenMessage('')}>×</button>}</div>}
    </main>
    <aside className="player-inspector" hidden={!activePanel} aria-label="Painel da opção selecionada">
      <div className="player-panel-heading"><h2>{playerTools.find(([id]) => id === activePanel)?.[2]}</h2><button type="button" onClick={() => setActivePanel(null)} aria-label="Recolher painel direito" title="Recolher painel e ampliar a cena">×</button></div>
      <div className="player-panel-scroll">
        <section id="player-panel-scene" hidden={activePanel !== 'scene'} className="player-option-panel">
          <p className="eyebrow">{session.campaignName}</p><h3>{activeScene?.name ?? 'Aguardando o mestre'}</h3>
          <p className="player-panel-help">{session.roomOpen ? 'Sala aberta' : 'Sala fechada'} · {online ? 'Conectado' : 'Reconectando…'} · {onlineCount} jogador{onlineCount === 1 ? '' : 'es'} online</p>
          <p className="player-panel-help">Você está jogando como {session.displayName}. A cena exibida é escolhida pelo mestre. Use a roda para zoom e a Mão para arrastar o mapa; o botão do meio também arrasta.</p>
          {activeScene?.vision?.enabled && <><label>Token observador<select value={activeScene.vision.observerTokenId ?? ''} onChange={event => void changeObserver(event.target.value)} disabled={!activeScene.vision.observers?.length}><option value="" disabled>Sem observador autorizado</option>{activeScene.vision.observers?.map(observer => <option key={observer.id} value={observer.id}>{observer.name}</option>)}</select></label><p className="player-panel-help">{activeScene.vision.observerTokenId ? `Visão: ${activeScene.vision.rangeMeters} m` : 'O mestre precisa atribuir um token com visão para você.'}</p></>}
        </section>
        <section id="player-panel-characters" hidden={activePanel !== 'characters'} className="player-option-panel">
          <p className="player-panel-help">A ficha abre sobre a cena. Minimizar preserva a edição; salve antes de trocar de personagem.</p>
          {session.characters.length ? <div className="player-character-list">{session.characters.map(character => <button type="button" key={character.id} onClick={() => openSheet(character)}><strong>{character.name}</strong><span>Abrir ficha ↗</span></button>)}</div> : <p className="player-panel-help">O mestre ainda não associou um personagem a você.</p>}
        </section>
        <div id="player-panel-dice" hidden={activePanel !== 'dice'}><DicePanel key={session.campaignId} campaignId={session.campaignId} characters={session.characters}/></div>
        <div id="player-panel-chat" hidden={activePanel !== 'chat'}><ChatPanel key={session.campaignId} campaignId={session.campaignId}/></div>
        <div id="player-panel-combat" hidden={activePanel !== 'combat'}>{activeScene ? <CombatPanel key={activeScene.id} scene={activeScene}/> : <p className="player-panel-help">O mestre ainda não ativou uma cena.</p>}</div>
        <div id="player-panel-sounds" hidden={activePanel !== 'sounds'}><SoundPanel key={session.campaignId} campaignId={session.campaignId}/></div>
        <div id="player-panel-voice" hidden={activePanel !== 'voice'}><VoicePanel key={session.campaignId} campaignId={session.campaignId}/></div>
      </div>
    </aside>
    <div className="player-window-dock">{editingCharacter && <TableWindow key={editingCharacter.id} title={`Ficha · ${editingCharacter.name}`} storageKey={`mesa-viva-player-sheet-${session.participantId}`} open={sheetOpen} onMinimize={() => setSheetOpen(false)} onRestore={() => setSheetOpen(true)}><CharacterSheetDialog character={editingCharacter} onClose={() => setSheetOpen(false)}/></TableWindow>}</div>
  </section>;
}

export function App() {
  const [view, setView] = useState<'campaigns' | 'lab'>('campaigns');
  const inviteCode = window.location.pathname.startsWith('/entrar/') ? decodeURIComponent(window.location.pathname.slice('/entrar/'.length).split('/')[0] ?? '') : '';
  const sceneId = window.location.pathname.startsWith('/cenas/') ? decodeURIComponent(window.location.pathname.slice('/cenas/'.length).split('/')[0] ?? '') : '';
  const [boot, setBoot] = useState<BootState>('loading');
  const [session, setSession] = useState<ParticipantSession | null>(null);

  async function detect() {
    setBoot('loading');
    try {
      const status = await api<{ configured: boolean; authenticated: boolean }>('/api/admin/status');
      if (!status.configured) { setBoot('setup'); return; }
      if (status.authenticated) { setBoot('admin'); return; }
      const result = await api<{ session: ParticipantSession | null }>('/api/session');
      if (result.session) { setSession(result.session); setBoot('guest'); return; }
      setBoot(inviteCode ? 'join' : 'login');
    } catch {
      setBoot('demo');
    }
  }

  useEffect(() => { void detect(); }, []);

  async function logoutAdmin() {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* leave the session view */ }
    setBoot('login');
  }

  async function logoutGuest() {
    try { await api('/api/session/logout', { method: 'POST' }); } catch { /* leave the session view */ }
    setSession(null);
    setBoot('login');
  }

  useEffect(() => {
    if (boot !== 'guest') return;
    document.title = `${session?.campaignName ?? 'Mesa Viva'} · Mesa Viva`;
    return () => { document.title = 'Mesa Viva'; };
  }, [boot, session]);

  const profile = boot === 'admin'
    ? { initials: 'LM', name: 'Mestre', detail: 'Administrador' }
    : boot === 'guest' && session
      ? { initials: session.displayName.slice(0, 2).toUpperCase(), name: session.displayName, detail: 'Jogador' }
      : boot === 'demo'
        ? { initials: 'MV', name: 'Mestre', detail: 'Prévia demonstrável' }
        : { initials: '–', name: 'Visitante', detail: 'Acesso' };

  if (boot === 'admin' && sceneId) return <SceneWorkspace initialSceneId={sceneId}/>;
  if (boot === 'guest' && session) return <GuestScreen key={`${session.campaignId}-${session.participantId}`} session={session} onLogout={logoutGuest}/>;

  return <div className="shell">
    <header>
      <Logo/>
      <nav>
        <button className={view === 'campaigns' ? 'active' : ''} onClick={() => setView('campaigns')}>Campanhas</button>
        <button className={view === 'lab' ? 'active' : ''} onClick={() => setView('lab')}>Laboratório</button>
      </nav>
      <div className="profile"><span>{profile.initials}</span><div><strong>{profile.name}</strong><small>{profile.detail}</small></div>
        {boot === 'admin' && <button className="profile-action" onClick={logoutAdmin}>Sair</button>}
      </div>
    </header>
    {view === 'lab' ? <Laboratory/> : boot === 'admin' ? <CampaignsScreen mode="live"/> : boot === 'demo' ? <CampaignsScreen mode="demo"/> : boot === 'join' ? <JoinScreen inviteCode={inviteCode}/> : boot === 'setup' ? <SetupScreen onDone={detect}/> : boot === 'login' ? <LoginScreen onDone={detect}/> : <div className="boot-screen"><div className="loading-line"/><p>Preparando a mesa...</p></div>}
    <footer><span>React + TypeScript + Vite</span><span>Fastify + Socket.IO + SQLite</span><span>Docker Compose + Caddy</span></footer>
  </div>;
}
