import { useEffect, useRef, useState } from 'react';
export function useChatNotification(campaignId: string) {
  const key = `mesa-viva-chat-notification-${campaignId}`;
  const [preferred, setPreferred] = useState(() => { try { return localStorage.getItem(key) === 'on'; } catch { return false; } });
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState('');
  const context = useRef<AudioContext | null>(null);
  const enabled = useRef(false);
  const last = useRef(0);
  useEffect(() => () => { enabled.current = false; if (context.current) { context.current.onstatechange = null; void context.current.close(); } context.current = null; }, [campaignId]);
  function play() {
    const audio = context.current;
    if (!enabled.current || !audio || audio.state !== 'running' || Date.now() - last.current < 800) return;
    last.current = Date.now();
    const oscillator = audio.createOscillator(); const gain = audio.createGain();
    oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(660, audio.currentTime); oscillator.frequency.setValueAtTime(880, audio.currentTime + .11);
    gain.gain.setValueAtTime(0, audio.currentTime); gain.gain.linearRampToValueAtTime(.065, audio.currentTime + .015); gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .3);
    oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(); oscillator.stop(audio.currentTime + .32);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
  async function toggle() {
    setNotice('');
    if (enabled.current && ready) { enabled.current = false; setReady(false); setPreferred(false); try { localStorage.setItem(key, 'off'); } catch { /* optional */ } return; }
    try {
      const audio = context.current ??= new AudioContext();
      audio.onstatechange = () => setReady(enabled.current && audio.state === 'running');
      await audio.resume();
      if (audio !== context.current) return;
      if (audio.state !== 'running') throw new Error('audio_locked');
      enabled.current = true; setReady(true); setPreferred(true); try { localStorage.setItem(key, 'on'); } catch { /* optional */ } play();
    } catch { setNotice('O navegador não liberou o som. Clique novamente para autorizar os avisos.'); }
  }
  return { preferred, ready, notice, toggle, play };
}
