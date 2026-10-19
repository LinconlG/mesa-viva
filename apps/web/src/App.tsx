import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import type { ParticipantSession } from '@mesa-viva/protocol';
import { ApiError, api, errorMessage } from './api';
import { CampaignsScreen } from './CampaignsScreen';
import { Laboratory } from './Laboratory';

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

function GuestScreen({ session, onLogout }: { session: ParticipantSession; onLogout: () => void }) {
  const [online, setOnline] = useState(false);
  const [onlineCount, setOnlineCount] = useState(1);

  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('connect', () => setOnline(true));
    socket.on('disconnect', reason => {
      setOnline(false);
      if (reason === 'io server disconnect') onLogout();
    });
    socket.on('campaign:presence', payload => { if (payload.campaignId === session.campaignId) setOnlineCount(payload.onlineParticipantIds.length); });
    return () => { socket.disconnect(); };
  }, [session.campaignId]);

  return <div className="guest-page">
    <section className="guest-hero">
      <div>
        <p className="eyebrow">Sua mesa</p>
        <h1>{session.campaignName}</h1>
        <p>{session.roomOpen ? 'A sala está aberta. Seu acesso foi recuperado por esta sessão.' : 'A sala está fechada. Seus personagens continuam guardados.'}</p>
        <div className="guest-meta"><span className={`live-pill ${online ? 'live' : 'offline'}`}><i />{online ? 'presença ativa' : 'reconectando'}</span><span>{onlineCount} jogador{onlineCount === 1 ? '' : 'es'} online</span></div>
      </div>
      <button className="ghost-button guest-logout" onClick={onLogout}>Sair</button>
    </section>
    <section className="guest-characters">
      <div className="section-heading"><div><p className="eyebrow">Acesso persistente</p><h2>Seus personagens</h2></div><span>{session.characters.length}</span></div>
      {session.characters.length === 0 ? <div className="empty-state tall"><span>◇</span><p>O mestre ainda não associou um personagem a você.</p></div> : <div className="guest-character-grid">{session.characters.map(character => <article key={character.id}><span>✦</span><strong>{character.name}</strong><small>Ficha vinculada a {session.displayName}</small></article>)}</div>}
    </section>
    <p className="guest-footnote">Para entrar em outro dispositivo, peça ao mestre um novo convite e recupere o mesmo participante na aprovação.</p>
  </div>;
}

export function App() {
  const [view, setView] = useState<'campaigns' | 'lab'>('campaigns');
  const inviteCode = window.location.pathname.startsWith('/entrar/') ? decodeURIComponent(window.location.pathname.slice('/entrar/'.length).split('/')[0] ?? '') : '';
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

  return <div className="shell">
    <header>
      <Logo/>
      <nav>
        <button className={view === 'campaigns' ? 'active' : ''} onClick={() => setView('campaigns')}>Campanhas</button>
        <button className={view === 'lab' ? 'active' : ''} onClick={() => setView('lab')}>Laboratório</button>
      </nav>
      <div className="profile"><span>{profile.initials}</span><div><strong>{profile.name}</strong><small>{profile.detail}</small></div>
        {boot === 'admin' && <button className="profile-action" onClick={logoutAdmin}>Sair</button>}
        {boot === 'guest' && <button className="profile-action" onClick={logoutGuest}>Sair</button>}
      </div>
    </header>
    {view === 'lab' ? <Laboratory/> : boot === 'admin' ? <CampaignsScreen mode="live"/> : boot === 'demo' ? <CampaignsScreen mode="demo"/> : boot === 'guest' && session ? <GuestScreen session={session} onLogout={logoutGuest}/> : boot === 'join' ? <JoinScreen inviteCode={inviteCode}/> : boot === 'setup' ? <SetupScreen onDone={detect}/> : boot === 'login' ? <LoginScreen onDone={detect}/> : <div className="boot-screen"><div className="loading-line"/><p>Preparando a mesa...</p></div>}
    <footer><span>React + TypeScript + Vite</span><span>Fastify + Socket.IO + SQLite</span><span>Docker Compose + Caddy</span></footer>
  </div>;
}
