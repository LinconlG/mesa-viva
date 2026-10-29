import { useEffect, useRef, useState } from 'react';
import type { SceneSoundSettings as Settings, SoundPlaylist } from '@mesa-viva/protocol';
import { api, errorMessage } from './api';

export function SceneSoundSettings({ campaignId, settings, playlists, onRefresh }: { campaignId: string; settings: Settings; playlists: SoundPlaylist[]; onRefresh: () => void }) {
  const [draft, setDraft] = useState(settings);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const locked = useRef(false);
  useEffect(() => { if (!dirty) setDraft(settings); }, [settings, dirty]);
  const valid = !draft.playlistId || playlists.some(list => list.id === draft.playlistId && !list.archived);
  async function save() {
    if (locked.current || !valid) return;
    locked.current = true; setSaving(true);
    try {
      const result = await api<{ settings: Settings }>(`/api/campaigns/${campaignId}/sounds/scenes/${settings.sceneId}`, { method: 'PUT', body: JSON.stringify(draft) });
      setDraft(result.settings); setDirty(false); setNotice('Associação salva. A música atual não foi alterada.'); onRefresh();
    } catch (error) { setNotice(errorMessage(error)); onRefresh(); }
    finally { locked.current = false; setSaving(false); }
  }
  return <details className="sound-scene-settings"><summary>Playlist desta cena</summary><p className="sound-help">Configuração da cena que você está editando. Abrir o editor ou salvar aqui não altera o áudio da sala.</p><form onSubmit={event => { event.preventDefault(); void save(); }}><fieldset disabled={saving}>
    <label>Playlist associada<select value={draft.playlistId ?? ''} onChange={event => { setDraft({ ...draft, playlistId: event.target.value || null, autoplay: event.target.value ? draft.autoplay : false }); setDirty(true); }}><option value="">Nenhuma — manter o som atual</option>{playlists.filter(list => !list.archived || list.id === draft.playlistId).map(list => <option value={list.id} key={list.id}>{list.name}{list.archived ? ' (arquivada)' : ''}</option>)}</select></label>
    <label><input type="checkbox" disabled={!draft.playlistId || !valid} checked={draft.autoplay} onChange={event => { setDraft({ ...draft, autoplay: event.target.checked }); setDirty(true); }}/> Iniciar esta playlist ao ativar a cena para os jogadores</label>
    <p className="sound-help">Desmarcado por padrão. Ao ativar uma cena diferente com sala aberta, inicia a lista do começo com seu crossfade; ambientes continuam. Sem associação ou com opção desligada, o áudio não muda.</p>
    {!valid && <p className="sound-notice">A playlist foi arquivada ou está indisponível. Selecione outra para ativar a associação.</p>}
    <div className="sound-actions"><button type="submit" disabled={!dirty || !valid}>Salvar associação</button><button type="button" onClick={() => { if (!dirty || window.confirm('Descartar os ajustes ainda não salvos?')) { setDraft(settings); setDirty(false); setNotice(''); } }}>Recarregar associação salva</button></div>
    </fieldset></form>{notice && <p className="sound-notice" role="status">{notice}</p>}
  </details>;
}
