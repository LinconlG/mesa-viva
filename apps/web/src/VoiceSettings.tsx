import { useEffect, useState } from 'react';
import type { VoiceState, VoiceSettings as Settings } from '@mesa-viva/protocol';
import { api } from './api';

export function VoiceSettings({ state, onSaved }: { state: VoiceState; onSaved: (state: VoiceState) => void }) {
  const [draft, setDraft] = useState({ ...state.settings, mode: state.mode });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!dirty) setDraft({ ...state.settings, mode: state.mode }); }, [state.settings.revision, state.mode, dirty]);
  async function save() {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const incoming = await api<VoiceState>(`/api/campaigns/${state.campaignId}/voice/settings`, { method: 'PUT', body: JSON.stringify(draft) });
      onSaved(incoming); setDirty(false); setNotice('Configuração de voz salva.');
    } catch { setNotice('Não foi possível salvar. Confira os alcances; se outra tela alterou a configuração, recarregue a versão atual.'); }
    finally { setBusy(false); }
  }
  async function reload() {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const incoming = await api<VoiceState>(`/api/campaigns/${state.campaignId}/voice`);
      onSaved(incoming); setDraft({ ...incoming.settings, mode: incoming.mode }); setDirty(false);
    } catch { setNotice('Não foi possível recarregar a configuração da sala.'); }
    finally { setBusy(false); }
  }
  return <details className="voice-settings"><summary>Alcance e modo da sala</summary><div className="voice-panel">
    <label>Modo da sala<select value={draft.mode} onChange={event => { setDirty(true); setDraft({ ...draft, mode: event.target.value as VoiceState['mode'] }); }}><option value="distance">Voz por distância</option><option value="global">Voz global · preparação / fora de personagem</option></select></label>
    <label>Volume pleno até (metros)<input type="number" min="0" max="999" step="0.5" value={draft.fullVolumeMeters} onChange={event => { setDirty(true); setDraft({ ...draft, fullVolumeMeters: event.target.valueAsNumber }); }}/></label>
    <label>Silêncio a partir de (metros)<input type="number" min="0.5" max="1000" step="0.5" value={draft.maximumMeters} onChange={event => { setDirty(true); setDraft({ ...draft, maximumMeters: event.target.valueAsNumber }); }}/></label>
    <label>Redução do volume<select value={draft.curve} onChange={event => { setDirty(true); setDraft({ ...draft, curve: event.target.value as Settings['curve'] }); }}><option value="linear">Linear · redução uniforme</option><option value="smooth">Suave · transição gradual nas extremidades</option><option value="squared">Acentuada · voz diminui mais rápido</option></select></label>
    <small>O alcance máximo deve ser maior que o alcance de volume pleno. O modo global é temporário e termina ao encerrar/renovar a sala ou reiniciar o servidor.</small>
    {dirty && state.settings.revision !== draft.revision && <p role="status">Há uma versão mais recente. Recarregue antes de salvar.</p>}
    <div className="voice-actions"><button disabled={!dirty || busy || !Number.isFinite(draft.fullVolumeMeters) || !Number.isFinite(draft.maximumMeters) || draft.maximumMeters <= draft.fullVolumeMeters} onClick={() => void save()}>Salvar voz da sala</button><button disabled={busy} onClick={() => void reload()}>Recarregar configuração</button></div>
    {notice && <p role="status">{notice}</p>}
  </div></details>;
}
