import { useEffect, useRef, useState } from 'react';
import type { SoundState, SoundTrack } from '@mesa-viva/protocol';

type LocalSound = { master: number; music: number; effects: number; muted: boolean };
type Player = { audio: HTMLAudioElement; track: SoundTrack; short: boolean };
const activated = new Set<string>();
const defaults: LocalSound = { master: .8, music: .8, effects: .8, muted: false };

export function useSoundPlayer(campaignId: string, state: SoundState | null, clockOffset: number) {
  const [enabled, setEnabled] = useState(activated.has(campaignId));
  const [error, setError] = useState('');
  const [local, setLocal] = useState<LocalSound>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(`mesa-viva-sound-${campaignId}`) ?? 'null') as LocalSound | null;
      return stored && [stored.master, stored.music, stored.effects].every(value => Number.isFinite(value) && value >= 0 && value <= 1) && typeof stored.muted === 'boolean' ? stored : defaults;
    } catch { return defaults; }
  });
  const players = useRef(new Map<string, Player>());
  const seen = useRef(new Set<string>());
  const stateRef = useRef(state); stateRef.current = state;
  const localRef = useRef(local); localRef.current = local;
  const enabledRef = useRef(enabled); enabledRef.current = enabled;
  const offsetRef = useRef(clockOffset); offsetRef.current = clockOffset;
  const epoch = useRef(state?.effectEpoch ?? 0);
  const alive = useRef(true);
  const url = (id: string) => `/api/campaigns/${campaignId}/sounds/assets/${id}/file`;

  function release(player: Player) {
    player.audio.onloadedmetadata = null; player.audio.onerror = null;
    player.audio.pause(); player.audio.removeAttribute('src'); player.audio.load();
  }
  function desired(track: SoundTrack) {
    const elapsed = track.offset + (track.paused ? 0 : Math.max(0, Date.now() + offsetRef.current - track.startedAt) / 1000);
    return track.loop ? elapsed % track.asset.duration : Math.min(elapsed, track.asset.duration);
  }
  function volume(player: Player) {
    const { track } = player; const prefs = localRef.current; const now = Date.now() + offsetRef.current;
    const fade = stateRef.current?.fade;
    const envelope = fade?.track.id === track.id ? Math.max(0, Math.min(1, 1 - (now - fade.startedAt) / (fade.duration * 1000))) : track.fadeInSeconds ? Math.max(0, Math.min(1, (now - track.startedAt) / (track.fadeInSeconds * 1000))) : 1;
    return prefs.muted ? 0 : prefs.master * (track.asset.kind === 'music' ? prefs.music : prefs.effects) * track.volume * envelope;
  }
  function synchronize(player: Player) {
    const { audio, track } = player;
    audio.volume = volume(player);
    audio.loop = track.loop;
    if (!enabledRef.current || track.paused || (!track.loop && desired(track) >= track.asset.duration)) { audio.pause(); return; }
    if (audio.readyState >= 1 && Number.isFinite(audio.duration)) {
      const target = Math.max(0, Math.min(desired(track), Math.max(0, audio.duration - .01)));
      if (Math.abs(audio.currentTime - target) > .45) try { audio.currentTime = target; } catch { /* Wait for a seekable range. */ }
    }
    if (audio.paused) void audio.play().catch(reason => {
      if (!alive.current || !enabledRef.current) return;
      if (reason instanceof DOMException && reason.name === 'AbortError') return;
      if (reason instanceof DOMException && reason.name === 'NotAllowedError') {
        enabledRef.current = false; setEnabled(false); activated.delete(campaignId); setError('O navegador bloqueou o áudio. Clique em Ativar áudio.');
        for (const item of players.current.values()) item.audio.pause();
      } else setError(`Não foi possível reproduzir ${track.asset.name}. Confira o arquivo ou a conexão.`);
    });
  }
  function ensure(track: SoundTrack, short = false) {
    let player = players.current.get(track.id);
    if (!player) {
      const audio = new Audio(); audio.preload = 'auto';
      player = { audio, track, short }; players.current.set(track.id, player);
      const current = player;
      audio.onloadedmetadata = () => synchronize(current);
      audio.onerror = () => { if (alive.current) setError(`Falha ao carregar ${track.asset.name}. Verifique o formato ou a conexão.`); };
      audio.src = url(track.asset.id);
    }
    player.track = track; synchronize(player);
  }
  function sync() {
    const current = stateRef.current;
    if (!current) return;
    if (epoch.current !== current.effectEpoch) {
      for (const [id, player] of players.current) if (player.short) { release(player); players.current.delete(id); }
      epoch.current = current.effectEpoch;
    }
    const outgoing = current.fade && Date.now() + offsetRef.current < current.fade.startedAt + current.fade.duration * 1000 ? [current.fade.track] : [];
    const tracks = [...(current.music ? [current.music] : []), ...outgoing, ...current.ambients];
    const ids = new Set(tracks.map(track => track.id));
    for (const [id, player] of players.current) {
      if ((!player.short && !ids.has(id)) || (player.short && (player.audio.ended || desired(player.track) >= player.track.asset.duration))) { release(player); players.current.delete(id); }
    }
    if (enabledRef.current) for (const track of tracks) ensure(track);
    for (const player of players.current.values()) synchronize(player);
  }
  function oneShot(track: SoundTrack) {
    if (seen.current.has(track.id)) return;
    seen.current.add(track.id);
    if (seen.current.size > 300) seen.current.delete(seen.current.values().next().value!);
    if (!enabledRef.current || Date.now() + offsetRef.current - track.startedAt > 1500) return;
    ensure(track, true);
  }
  function activate() {
    activated.add(campaignId); enabledRef.current = true; setEnabled(true); setError(''); sync();
  }
  function deactivate() {
    activated.delete(campaignId); enabledRef.current = false; setEnabled(false);
    for (const player of players.current.values()) player.audio.pause();
  }
  useEffect(() => { sync(); }, [state, local, enabled, clockOffset]);
  useEffect(() => { try { localStorage.setItem(`mesa-viva-sound-${campaignId}`, JSON.stringify(local)); } catch { /* Playback does not depend on storage availability. */ } }, [local, campaignId]);
  useEffect(() => {
    alive.current = true;
    const timer = setInterval(sync, 2000);
    const fadeTimer = setInterval(() => { for (const player of players.current.values()) player.audio.volume = volume(player); }, 50);
    return () => { alive.current = false; clearInterval(timer); clearInterval(fadeTimer); for (const player of players.current.values()) release(player); players.current.clear(); };
  }, [campaignId]);
  return { enabled, activate, deactivate, local, setLocal, error, oneShot };
}
