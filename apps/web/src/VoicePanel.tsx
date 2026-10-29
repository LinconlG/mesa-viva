import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, createLocalAudioTrack, supportsAudioOutputSelection, type LocalAudioTrack, type RemoteAudioTrack } from 'livekit-client';
import { api, ApiError } from './api';
import { io } from 'socket.io-client';
import type { VoiceState } from '@mesa-viva/protocol';
import { VoiceSettings } from './VoiceSettings';
import './voice.css';

function voiceError(error: unknown) {
  if (error instanceof ApiError) return ({ voice_not_configured: 'Configure o LiveKit no .env e reinicie o RPG.', voice_unavailable: 'LiveKit indisponível. Confira o serviço e as URLs configuradas.', room_closed: 'A sessão está fechada.', voice_access_denied: 'Você não tem acesso a esta chamada.', voice_rate_limit: 'Aguarde alguns segundos antes de entrar novamente.' } as Record<string, string>)[error.code] ?? 'Não foi possível acessar a chamada.';
  if (error instanceof DOMException && error.name === 'NotAllowedError') return 'Permissão negada. Libere o microfone nas configurações do navegador.';
  return 'Falha no áudio. Confira a permissão, os dispositivos e a conexão com o LiveKit.';
}

export function VoicePanel({ campaignId }: { campaignId: string }) {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [micEnabled, setMicEnabled] = useState(false);
  const [talking, setTalking] = useState(false);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'open' | 'ptt'>('ptt');
  const [keyCode, setKeyCode] = useState('Space');
  const [volume, setVolume] = useState(100);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [input, setInput] = useState('default');
  const [output, setOutput] = useState('default');
  const [people, setPeople] = useState<{ id: string; name: string; speaking: boolean }[]>([]);
  const [voiceState, setVoiceState] = useState<VoiceState | null>(null);
  const [signalReady, setSignalReady] = useState(false);
  const [publishAllowed, setPublishAllowed] = useState(false);
  const [observerBusy, setObserverBusy] = useState(false);
  const voiceRef = useRef<VoiceState | null>(null);
  const heartbeat = useRef(0);
  const roomRef = useRef<Room | null>(null);
  const micRef = useRef<LocalAudioTrack | null>(null);
  const generation = useRef(0);
  const joining = useRef(false);
  const capturing = useRef(false);
  const mounted = useRef(true);
  const audioHost = useRef<HTMLDivElement>(null);
  const tracks = useRef(new Map<RemoteAudioTrack, string>());
  const volumeRef = useRef(volume); volumeRef.current = volume;
  const wanted = useRef(false);
  const applying = useRef(false);
  const enabledRef = useRef(micEnabled); enabledRef.current = micEnabled;
  const modeRef = useRef(mode); modeRef.current = mode;
  const path = `/api/campaigns/${campaignId}/voice`;

  function applyVolumes() {
    const fresh = Date.now() - heartbeat.current < 2500;
    for (const [track, identity] of tracks.current) track.setVolume(fresh ? volumeRef.current / 100 * (voiceRef.current?.gains[identity] ?? 0) : 0);
  }
  function acceptState(incoming: VoiceState) {
    if (!mounted.current || incoming.campaignId !== campaignId || (voiceRef.current && incoming.serverAt < voiceRef.current.serverAt)) return;
    const room = roomRef.current;
    if (room?.name && incoming.room !== room.name) { leave('A sala de voz foi renovada. Entre novamente.'); return; }
    voiceRef.current = incoming; heartbeat.current = Date.now(); setVoiceState(incoming); setSignalReady(true); applyVolumes();
    if (!incoming.canSpeak && enabledRef.current) { enabledRef.current = false; wanted.current = false; setMicEnabled(false); void applyMic(); }
  }
  async function changeObserver(tokenId: string) {
    if (observerBusy) return;
    setObserverBusy(true); setNotice('');
    try { acceptState(await api<VoiceState>(`${path}/observer`, { method: 'PUT', body: JSON.stringify({ tokenId: tokenId || null }) })); }
    catch { setNotice('Observador indisponível. Escolha um token autorizado da cena em exibição.'); }
    finally { if (mounted.current) setObserverBusy(false); }
  }

  function refreshPeople(room: Room) {
    if (!mounted.current || roomRef.current !== room) return;
    setPeople([room.localParticipant, ...room.remoteParticipants.values()].map(person => ({ id: person.identity, name: person.name || 'Participante', speaking: person.isSpeaking })));
  }
  function clearAudio() {
    for (const track of tracks.current.keys()) for (const element of track.detach()) element.remove();
    tracks.current.clear();
    micRef.current?.stop(); micRef.current = null;
  }
  function leave(message = '') {
    generation.current++; wanted.current = false; enabledRef.current = false;
    heartbeat.current = 0;
    const room = roomRef.current; roomRef.current = null;
    clearAudio(); if (room) void room.disconnect();
    if (mounted.current) { setConnected(false); setMicEnabled(false); setTalking(false); setPeople([]); setSignalReady(false); setPublishAllowed(false); setOutput('default'); setNotice(message); }
  }
  async function applyMic() {
    if (applying.current) return;
    applying.current = true;
    try {
      while (micRef.current) {
        const track = micRef.current;
        const shouldTalk = wanted.current && enabledRef.current && Boolean(roomRef.current) && Boolean(voiceRef.current?.canSpeak) && Date.now() - heartbeat.current < 2500;
        if (shouldTalk) await track.unmute(); else await track.mute();
        if (micRef.current !== track) continue;
        if (mounted.current) setTalking(!track.isMuted);
        if (shouldTalk === (wanted.current && enabledRef.current && Boolean(roomRef.current) && Boolean(voiceRef.current?.canSpeak) && Date.now() - heartbeat.current < 2500)) break;
      }
    } catch { leave('O microfone falhou. Entre novamente para tentar.'); }
    finally { applying.current = false; }
  }
  function push(pressed: boolean) {
    wanted.current = modeRef.current === 'open' ? enabledRef.current : pressed;
    void applyMic();
  }
  async function devices() {
    if (!navigator.mediaDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (mounted.current) { setInputs(list.filter(device => device.kind === 'audioinput')); setOutputs(list.filter(device => device.kind === 'audiooutput')); }
    } catch { if (mounted.current) setNotice('Não foi possível listar os dispositivos de áudio.'); }
  }
  async function join() {
    if (joining.current || roomRef.current) return;
    if (!window.isSecureContext || !navigator.mediaDevices) { setNotice('Voz exige HTTPS com certificado confiável. Na LAN, instale a CA local em cada aparelho e use o endereço HTTPS fornecido pelo anfitrião. HTTP em localhost serve apenas para uso neste PC.'); return; }
    joining.current = true; setBusy(true); setNotice('');
    const stamp = ++generation.current;
    const room = new Room({ webAudioMix: true }); roomRef.current = room;
    room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
      if (track.kind !== Track.Kind.Audio || roomRef.current !== room) return;
      const audio = track as RemoteAudioTrack;
      tracks.current.set(audio, participant.identity); applyVolumes();
      audioHost.current?.appendChild(audio.attach());
    });
    room.on(RoomEvent.TrackUnsubscribed, track => { for (const element of track.detach()) element.remove(); tracks.current.delete(track as RemoteAudioTrack); });
    for (const event of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.ActiveSpeakersChanged, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted] as const) room.on(event, () => refreshPeople(room));
    room.on(RoomEvent.ParticipantPermissionsChanged, () => { if (roomRef.current === room) setPublishAllowed(Boolean(room.localParticipant.permissions?.canPublish)); });
    room.on(RoomEvent.LocalTrackUnpublished, publication => {
      if (roomRef.current !== room || publication.track !== micRef.current) return;
      micRef.current?.stop(); micRef.current = null; enabledRef.current = false; wanted.current = false;
      setMicEnabled(false); setTalking(false);
    });
    room.on(RoomEvent.Reconnecting, () => { wanted.current = false; void applyMic(); if (mounted.current) setNotice('Reconectando a voz…'); });
    room.on(RoomEvent.Reconnected, () => { if (mounted.current) setNotice('Reconectado. Microfone silenciado por segurança; reative-o para falar.'); enabledRef.current = false; wanted.current = false; setMicEnabled(false); void applyMic(); });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => { if (!room.canPlaybackAudio && mounted.current) setNotice('Clique em “Liberar escuta” para permitir o áudio no navegador.'); });
    room.on(RoomEvent.Disconnected, () => { if (roomRef.current === room) leave('Chamada encerrada. Se a sessão continua aberta, entre novamente.'); });
    try {
      // Invoke from the click, before network awaits, to unlock browser playback.
      const unlock = room.startAudio().catch(() => undefined);
      const result = await api<{ url: string; token: string; room: string; state: VoiceState }>(`${path}/join`, { method: 'POST', body: '{}' });
      if (stamp !== generation.current) return;
      acceptState(result.state);
      await room.connect(result.url, result.token);
      await unlock;
      if (stamp !== generation.current) { await room.disconnect(); return; }
      setConnected(true); setPublishAllowed(Boolean(room.localParticipant.permissions?.canPublish)); refreshPeople(room); void devices();
      setNotice('Você entrou somente para ouvir. Ative o microfone se quiser falar.');
    } catch (error) { if (stamp === generation.current) leave(voiceError(error)); }
    finally { joining.current = false; if (mounted.current) setBusy(false); }
  }
  async function toggleMic() {
    const room = roomRef.current;
    if (!room || !connected || capturing.current) return;
    if (enabledRef.current) { enabledRef.current = false; wanted.current = false; setMicEnabled(false); void applyMic(); return; }
    if (!voiceRef.current?.canSpeak || !publishAllowed || Date.now() - heartbeat.current >= 2500) return;
    capturing.current = true; setMicBusy(true); setNotice('');
    const stamp = generation.current;
    let created: LocalAudioTrack | null = null;
    try {
      if (!micRef.current) {
        created = await createLocalAudioTrack({ deviceId: input, echoCancellation: true, noiseSuppression: true, autoGainControl: true });
        await created.mute();
        if (generation.current !== stamp) { created.stop(); return; }
        micRef.current = created;
        // SDK's generic LocalTrack parameter conflicts with exactOptionalPropertyTypes.
        await room.localParticipant.publishTrack(created as Parameters<typeof room.localParticipant.publishTrack>[0], { source: Track.Source.Microphone });
      }
      if (generation.current !== stamp) { created?.stop(); return; }
      enabledRef.current = true; setMicEnabled(true); wanted.current = modeRef.current === 'open';
      await applyMic(); void devices();
    } catch (error) { created?.stop(); if (micRef.current === created) micRef.current = null; if (generation.current === stamp) setNotice(voiceError(error)); }
    finally { capturing.current = false; if (mounted.current) setMicBusy(false); }
  }
  useEffect(() => {
    mounted.current = true;
    const changed = () => { void devices(); };
    navigator.mediaDevices?.addEventListener('devicechange', changed);
    return () => { mounted.current = false; leave(); navigator.mediaDevices?.removeEventListener('devicechange', changed); };
  }, [campaignId]);
  useEffect(() => {
    let current = true;
    const socket = io({ transports: ['websocket', 'polling'] });
    const load = async () => {
      try { const state = await api<VoiceState>(path); if (current) acceptState(state); }
      catch (error) { if (current) setNotice(voiceError(error)); }
    };
    socket.on('session:ready', role => { if (role.role === 'admin') socket.emit('admin:watch', campaignId, () => { void load(); }); else void load(); });
    socket.on('voice:state', (state: VoiceState) => { if (current) acceptState(state); });
    socket.on('disconnect', () => {
      heartbeat.current = 0; applyVolumes(); wanted.current = false; enabledRef.current = false; void applyMic();
      if (current) { setSignalReady(false); setMicEnabled(false); }
    });
    return () => { current = false; socket.disconnect(); };
  }, [campaignId]);
  useEffect(() => {
    if (!connected) return;
    let current = true;
    const timer = setInterval(async () => {
      try {
        const status = await api<VoiceState>(path);
        if (current) acceptState(status);
      } catch { if (current) leave('Acesso à sessão indisponível. A voz foi desconectada por segurança.'); }
    }, 5000);
    return () => { current = false; clearInterval(timer); };
  }, [connected, campaignId]);
  useEffect(() => {
    if (!connected) return;
    const timer = setInterval(() => {
      if (Date.now() - heartbeat.current < 2500) return;
      applyVolumes(); wanted.current = false; enabledRef.current = false; void applyMic(); setSignalReady(false); setMicEnabled(false);
    }, 500);
    return () => clearInterval(timer);
  }, [connected]);
  useEffect(() => {
    function typing(target: EventTarget | null) { return target instanceof Element && Boolean(target.closest('input,textarea,select,button,[contenteditable="true"],[role="textbox"]')); }
    const down = (event: KeyboardEvent) => {
      if (modeRef.current !== 'ptt' || !enabledRef.current || event.code !== keyCode || event.repeat || event.ctrlKey || event.altKey || event.metaKey || typing(event.target)) return;
      event.preventDefault(); push(true);
    };
    const up = (event: KeyboardEvent) => { if (event.code === keyCode && modeRef.current === 'ptt') { wanted.current = false; void applyMic(); } };
    const blur = () => { wanted.current = false; void applyMic(); };
    const visibility = () => { if (document.hidden) blur(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur); document.addEventListener('visibilitychange', visibility);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', visibility); };
  }, [keyCode]);

  return <section className="voice-panel" aria-label="Voz da sessão">
    <p>{voiceState?.mode === 'global' ? 'Voz global · todos na chamada se ouvem.' : 'Voz por distância · paredes, luz e câmera não alteram o volume.'}</p>
    {voiceState && <>
      {voiceState.admin && <VoiceSettings state={voiceState} onSaved={acceptState}/>}
      <label>{voiceState.admin ? 'Escuta do mestre' : 'Observador da voz'}<select disabled={observerBusy} value={voiceState.observerId ?? ''} onChange={event => void changeObserver(event.target.value)}>
        {voiceState.admin ? <option value="">Ouvir todos · mestre global</option> : !voiceState.observerId ? <option value="">Sem token autorizado</option> : null}
        {voiceState.observers.map(observer => <option key={observer.id} value={observer.id}>{observer.name}</option>)}
      </select></label>
      <small>{voiceState.admin ? 'Sua fala continua global mesmo ao simular a escuta de um token.' : 'Usa o mesmo observador selecionado na cena; apenas um token por vez.'}</small>
      {!voiceState.canSpeak && <p role="status">Sem token autorizado nesta cena: você ouve o mestre, mas não fala como personagem. O mestre pode atribuir um token com visão ou liberar voz global.</p>}
    </>}
    <div className="voice-actions"><button disabled={busy} onClick={() => connected ? leave() : void join()}>{busy ? 'Conectando…' : connected ? 'Sair da chamada' : 'Entrar na chamada'}</button>
      {connected && <button onClick={() => void roomRef.current?.startAudio().catch(error => setNotice(voiceError(error)))}>Liberar escuta</button>}</div>
    {connected && <>
      {!signalReady && <p role="status">Aguardando atualização da mesa. Voz silenciada por segurança.</p>}
      <button disabled={micBusy || (!micEnabled && (!voiceState?.canSpeak || !publishAllowed || !signalReady))} aria-pressed={micEnabled} onClick={() => void toggleMic()}>{micBusy ? 'Solicitando microfone…' : micEnabled ? 'Silenciar microfone' : 'Ativar microfone'}</button>
      <p className={talking ? 'voice-live' : ''} role="status">{talking ? '● Transmitindo sua voz' : micEnabled ? 'Microfone pronto · aguarde ou pressione para falar' : 'Microfone silenciado'}</p>
      <label>Modo de fala<select value={mode} onChange={event => { const value = event.target.value as 'open' | 'ptt'; modeRef.current = value; setMode(value); wanted.current = enabledRef.current && value === 'open'; void applyMic(); }}><option value="ptt">Pressionar para falar</option><option value="open">Microfone aberto</option></select></label>
      {mode === 'ptt' && <><label>Tecla de fala<select value={keyCode} onChange={event => { wanted.current = false; void applyMic(); setKeyCode(event.target.value); }}><option value="Space">Espaço</option><option value="KeyV">V</option><option value="KeyB">B</option></select></label><button className="voice-ptt" disabled={!micEnabled} onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); push(true); }} onPointerUp={() => push(false)} onPointerCancel={() => push(false)} onLostPointerCapture={() => push(false)} onKeyDown={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); push(true); } }} onKeyUp={() => push(false)} onBlur={() => push(false)}>Segure para falar</button><small>A tecla de fala não é acionada enquanto você digita em um campo.</small></>}
      <label>Microfone<select value={input} disabled={micBusy} onChange={async event => { const id = event.target.value; wanted.current = false; enabledRef.current = false; setMicEnabled(false); await applyMic(); try { await roomRef.current?.switchActiveDevice('audioinput', id); setInput(id); } catch (error) { setNotice(voiceError(error)); } }}><option value="default">Padrão do sistema</option>{inputs.filter(device => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microfone ${index + 1}`}</option>)}</select></label>
      {supportsAudioOutputSelection() ? <label>Saída de voz<select value={output} onChange={async event => { const id = event.target.value; try { await roomRef.current?.switchActiveDevice('audiooutput', id); setOutput(id); } catch (error) { setNotice(voiceError(error)); } }}><option value="default">Padrão do sistema</option>{outputs.filter(device => device.deviceId !== 'default').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Saída ${index + 1}`}</option>)}</select></label> : <small>Este navegador usa a saída de áudio definida no sistema.</small>}
      <label>Volume das vozes · {volume}%<input type="range" min="0" max="100" value={volume} onChange={event => { const value = Number(event.target.value); setVolume(value); volumeRef.current = value; applyVolumes(); }}/></label>
      <ul className="voice-people" aria-label="Pessoas na chamada">{people.map(person => { const audible = person.id === roomRef.current?.localParticipant.identity || (voiceState?.gains[person.id] ?? 0) > 0; return <li key={person.id} className={person.speaking && audible ? 'voice-live' : ''}>{person.speaking && audible ? '● ' : ''}{person.name}</li>; })}</ul>
    </>}
    {notice && <p role="status">{notice}</p>}
    <small>Microfone opcional. Sem gravação. Use fones para evitar eco entre abas.</small>
    <div ref={audioHost} hidden/>
  </section>;
}
