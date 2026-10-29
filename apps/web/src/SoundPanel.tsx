import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { SoundAsset, SoundCommand, SoundState, SoundPlaylist, SceneSoundSettings as SceneSettings } from '@mesa-viva/protocol';
import { ApiError, api, errorMessage } from './api';
import { useSoundPlayer } from './useSoundPlayer';
import './sounds.css';
import { SoundPlaylists } from './SoundPlaylists';
import { SoundLibrary } from './SoundLibrary';
import { SceneSoundSettings } from './SceneSoundSettings';

const kindNames = { music: 'Música', effect: 'Efeito curto', ambient: 'Ambiente contínuo' };
const formatDuration = (duration: number) => `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`;

async function readDuration(file: File) {
  const url = URL.createObjectURL(file); const audio = new Audio(); audio.preload = 'metadata';
  try {
    return await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Não foi possível ler a duração do áudio.')), 15000);
      audio.onloadedmetadata = () => { clearTimeout(timer); Number.isFinite(audio.duration) && audio.duration > 0 ? resolve(audio.duration) : reject(new Error('Duração de áudio inválida.')); };
      audio.onerror = () => { clearTimeout(timer); reject(new Error('Este arquivo não pode ser reproduzido pelo navegador. Use MP3, M4A/AAC, OGG ou WAV.')); };
      audio.src = url;
    });
  } finally { audio.onloadedmetadata = null; audio.onerror = null; audio.removeAttribute('src'); audio.load(); URL.revokeObjectURL(url); }
}

export function SoundPanel({ campaignId, admin = false, sceneId }: { campaignId: string; admin?: boolean; sceneId?: string }) {
  const [state, setState] = useState<SoundState | null>(null);
  const [assets, setAssets] = useState<SoundAsset[]>([]);
  const [playlists, setPlaylists] = useState<SoundPlaylist[]>([]);
  const [sceneSettings, setSceneSettings] = useState<SceneSettings | null>(null);
  const [transitionSeconds, setTransitionSeconds] = useState(3);
  const [clockOffset, setClockOffset] = useState(0);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<SoundAsset['kind']>('music');
  const [file, setFile] = useState<File | null>(null);
  const [previewId, setPreviewId] = useState('');
  const [repeatMusic, setRepeatMusic] = useState(true);
  const pending = useRef<SoundCommand | null>(null);
  const locked = useRef(false);
  const mounted = useRef(false);
  const scope = useRef(0);
  const currentState = useRef(state); currentState.current = state;
  const uploadRef = useRef<{ file: File; id: string; name: string; kind: SoundAsset['kind']; duration: number } | null>(null);
  const engine = useSoundPlayer(campaignId, state, clockOffset);
  const effectHandler = useRef(engine.oneShot); effectHandler.current = engine.oneShot;
  const path = `/api/campaigns/${campaignId}/sounds`;

  function accept(incoming: SoundState) {
    setState(current => !current || incoming.revision > current.revision || (incoming.revision === current.revision && incoming.serverAt >= current.serverAt) ? incoming : current);
  }
  async function load() {
    const sentAt = Date.now();
    const requestedScope = scope.current;
    try {
      const result = await api<{ state: SoundState; assets: SoundAsset[]; playlists?: SoundPlaylist[]; sceneSettings?: SceneSettings }>(`${path}${admin && sceneId ? `?sceneId=${encodeURIComponent(sceneId)}` : ''}`);
      if (!mounted.current || requestedScope !== scope.current) return;
      setClockOffset(result.state.serverAt - (sentAt + Date.now()) / 2); accept(result.state); setAssets(result.assets); setPlaylists(result.playlists ?? []);
      setSceneSettings(result.sceneSettings ?? null);
    } catch (error) { if (mounted.current) setNotice(errorMessage(error)); }
  }
  useEffect(() => {
    mounted.current = true;
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('session:ready', role => {
      if (role.role === 'admin') socket.emit('admin:watch', campaignId, () => { void load(); });
      else void load();
    });
    socket.on('sound:state', incoming => { if (incoming.campaignId === campaignId) accept(incoming); });
    socket.on('sound:library', payload => { if (payload.campaignId === campaignId) void load(); });
    socket.on('sound:effect', payload => { if (payload.campaignId === campaignId) effectHandler.current(payload.track); });
    socket.on('disconnect', () => setNotice('Conexão perdida. A reprodução em andamento continua localmente; reconectando…'));
    const timer = setInterval(() => { void load(); }, 10000);
    return () => { mounted.current = false; scope.current++; clearInterval(timer); socket.disconnect(); };
  }, [campaignId, sceneId]);
  async function command(change?: Omit<SoundCommand, 'commandId' | 'revision'>) {
    if (locked.current || !currentState.current) return;
    if (!pending.current && change) pending.current = { ...change, commandId: crypto.randomUUID(), revision: currentState.current.revision };
    if (!pending.current) return;
    locked.current = true; setBusy(true); setNotice('');
    try {
      const result = await api<{ state: SoundState }>(`${path}/control`, { method: 'POST', body: JSON.stringify(pending.current) });
      if (!mounted.current) return;
      accept(result.state); pending.current = null; setRetry(false);
    } catch (error) {
      if (!mounted.current) return;
      setNotice(errorMessage(error));
      if (error instanceof ApiError && error.status < 500) { pending.current = null; setRetry(false); void load(); }
      else setRetry(true);
    } finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  async function upload() {
    if (!file || uploading) return;
    setUploading(true); setNotice('');
    try {
      if (!uploadRef.current) {
        if (file.size > 25 * 1024 * 1024) throw new Error('O limite é de 25 MB por arquivo.');
        const duration = await readDuration(file);
        uploadRef.current = { file, id: crypto.randomUUID(), name: name.trim() || file.name, kind, duration };
      }
      const request = uploadRef.current;
      const header = new Uint8Array(await request.file.slice(0, 16).arrayBuffer());
      const signature = (start: number, end: number) => String.fromCharCode(...header.slice(start, end));
      const mime = signature(4, 8) === 'ftyp' ? 'audio/mp4' : signature(0, 4) === 'OggS' ? 'audio/ogg' : signature(0, 4) === 'RIFF' && signature(8, 12) === 'WAVE' ? 'audio/wav' : signature(0, 3) === 'ID3' || (header[0] === 255 && ((header[1] ?? 0) & 224) === 224) ? 'audio/mpeg' : '';
      if (!mime) throw new Error('Formato não reconhecido pelo conteúdo. Use MP3, M4A/AAC, OGG ou WAV válidos.');
      const query = new URLSearchParams({ assetId: request.id, name: request.name, kind: request.kind, duration: String(request.duration) });
      const result = await api<{ asset: SoundAsset }>(`${path}/assets?${query}`, { method: 'POST', headers: { 'content-type': mime }, body: request.file });
      if (!mounted.current) return;
      setAssets(items => [result.asset, ...items.filter(item => item.id !== result.asset.id)]); uploadRef.current = null; setFile(null); setName(''); setNotice('Áudio importado. A prévia é privada; tocar na sala é uma ação separada.');
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) uploadRef.current = null;
      if (mounted.current) setNotice(errorMessage(error));
    } finally { if (mounted.current) setUploading(false); }
  }
  const controlsDisabled = busy || retry || !state;
  const preview = assets.find(asset => asset.id === previewId);
  return <section className="sound-panel" aria-label="Músicas e efeitos importados">
    <div className="sound-enable"><button type="button" onClick={engine.activate}>{engine.enabled ? 'Reativar / conferir áudio' : 'Ativar áudio'}</button>{engine.enabled && <button type="button" onClick={engine.deactivate}>Desativar neste navegador</button>}</div>
    <p className="sound-help">Música e ambientes são compartilhados. Os volumes abaixo afetam só este navegador, sem distância ou paredes.</p>
    <div className="sound-local"><label><input type="checkbox" checked={engine.local.muted} onChange={event => engine.setLocal({ ...engine.local, muted: event.target.checked })}/> Silenciar tudo aqui</label>{(['master', 'music', 'effects'] as const).map(key => <label key={key}>{({ master: 'Geral', music: 'Música', effects: 'Efeitos / ambientes' })[key]} · {Math.round(engine.local[key] * 100)}%<input type="range" min="0" max="1" step="0.01" value={engine.local[key]} onChange={event => engine.setLocal({ ...engine.local, [key]: Number(event.target.value) })}/></label>)}</div>
    <div className="sound-now"><strong>Música: {state?.music?.asset.name ?? 'nenhuma'}</strong>{state?.music && <small>{state.music.paused ? 'Pausada' : 'Reproduzindo'} · {state.music.loop ? 'Repetindo' : 'Uma vez'} · {formatDuration(state.music.asset.duration)}</small>}
      {admin && <div className="sound-actions"><button type="button" disabled={controlsDisabled || !state?.music} onClick={() => void command({ action: state?.music?.paused ? 'resume' : 'pause' })}>{state?.music?.paused ? 'Retomar' : 'Pausar'}</button><button type="button" disabled={controlsDisabled || !state?.music} onClick={() => void command({ action: 'stop-music' })}>Parar música</button><button type="button" disabled={controlsDisabled} onClick={() => void command({ action: 'stop-all' })}>Parar tudo na sala</button></div>}
    </div>
    {(state?.ambients ?? []).map(track => <div className="sound-playing-effect" key={track.id}><span>↻ {track.asset.name}</span>{admin && <><label>Volume na sala<select disabled={controlsDisabled} value={track.volume} onChange={event => void command({ action: 'volume', instanceId: track.id, volume: Number(event.target.value) })}>{[0, .25, .5, .75, 1].map(value => <option value={value} key={value}>{value * 100}%</option>)}</select></label><button type="button" disabled={controlsDisabled} onClick={() => void command({ action: 'stop-effect', instanceId: track.id })}>Parar ambiente</button></>}</div>)}
    {admin && state?.music && <label>Volume desta música na sala<select disabled={controlsDisabled} value={state.music.volume} onChange={event => void command({ action: 'volume', instanceId: state.music!.id, volume: Number(event.target.value) })}>{[0, .25, .5, .75, 1].map(value => <option value={value} key={value}>{value * 100}%</option>)}</select></label>}
    {admin && <>
      <SoundPlaylists campaignId={campaignId} assets={assets} playlists={playlists} queue={state?.queue} disabled={controlsDisabled} onCommand={change => void command(change)} onRefresh={() => void load()}/>
      {sceneSettings && sceneSettings.sceneId === sceneId && <SceneSoundSettings key={sceneSettings.sceneId} campaignId={campaignId} settings={sceneSettings} playlists={playlists} onRefresh={() => void load()}/>}
      <details className="sound-import"><summary>Importar arquivo de áudio</summary><form onSubmit={event => { event.preventDefault(); void upload(); }}><fieldset disabled={uploading}><label>Nome<input maxLength={100} value={name} onChange={event => { setName(event.target.value); uploadRef.current = null; }}/></label><label>Categoria<select value={kind} onChange={event => { setKind(event.target.value as SoundAsset['kind']); uploadRef.current = null; }}>{Object.entries(kindNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label>MP3, M4A/AAC, OGG ou WAV · até 25 MB<input type="file" accept=".mp3,.m4a,.ogg,.wav,audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav" onChange={event => { setFile(event.target.files?.[0] ?? null); uploadRef.current = null; if (!name) setName(event.target.files?.[0]?.name ?? ''); }}/></label><button type="submit" disabled={!file}>{uploading ? 'Importando…' : 'Importar / confirmar importação'}</button></fieldset></form></details>
      <label className="sound-repeat"><input type="checkbox" checked={repeatMusic} onChange={event => setRepeatMusic(event.target.checked)}/> Repetir a próxima música iniciada</label>
      <label>Transição nas trocas avulsas / nova fila (segundos)<input type="number" min="0" max="15" step="0.5" value={transitionSeconds} onChange={event => setTransitionSeconds(Math.max(0, Math.min(15, Number(event.target.value) || 0)))}/></label>
      <SoundLibrary campaignId={campaignId} assets={assets} disabled={controlsDisabled} repeatMusic={repeatMusic} transitionSeconds={transitionSeconds} onCommand={change => void command(change)} onPreview={setPreviewId} onRefresh={() => void load()}/>
      {preview && <div className="sound-preview"><strong>Prévia só para o mestre: {preview.name}</strong><audio key={preview.id} controls preload="metadata" src={`${path}/assets/${preview.id}/file`}/><button type="button" onClick={() => setPreviewId('')}>Fechar prévia</button></div>}
      {retry && <button type="button" disabled={busy} onClick={() => void command()}>Confirmar comando pendente (sem repetir efeito)</button>}
    </>}
    {(notice || engine.error) && <p role="status" className="sound-notice">{notice} {engine.error}</p>}
  </section>;
}
