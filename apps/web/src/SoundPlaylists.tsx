import { useEffect, useRef, useState } from 'react';
import type { SoundAsset, SoundCommand, SoundPlaylist, SoundQueue } from '@mesa-viva/protocol';
import { api, errorMessage } from './api';

const emptyPlaylist = (): SoundPlaylist => ({ id: crypto.randomUUID(), name: '', assetIds: [], repeat: false, transitionSeconds: 3, revision: 0, archived: false });

export function SoundPlaylists({ campaignId, assets, playlists, queue, disabled, onCommand, onRefresh }: { campaignId: string; assets: SoundAsset[]; playlists: SoundPlaylist[]; queue: SoundQueue | null | undefined; disabled: boolean; onCommand: (change: Omit<SoundCommand, 'commandId' | 'revision'>) => void; onRefresh: () => void }) {
  const [draft, setDraft] = useState<SoundPlaylist>(emptyPlaylist);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [assetId, setAssetId] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const locked = useRef(false);
  const musics = assets.filter(asset => asset.kind === 'music' && !asset.archived);
  const label = (id: string) => assets.find(asset => asset.id === id)?.name ?? 'Música indisponível';
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
  function edit(change: Partial<SoundPlaylist>) { setDraft(current => ({ ...current, ...change })); setDirty(true); }
  function select(id: string) {
    if (dirty && !window.confirm('Descartar as alterações desta playlist ainda não salvas?')) return;
    setDraft(playlists.find(item => item.id === id) ?? emptyPlaylist()); setDirty(false); setNotice('');
  }
  function move(index: number, delta: number) {
    const ids = [...draft.assetIds]; const [id] = ids.splice(index, 1); ids.splice(index + delta, 0, id!); edit({ assetIds: ids });
  }
  async function save(archived = draft.archived) {
    if (locked.current || !draft.name.trim() || !draft.assetIds.length) return;
    locked.current = true; setSaving(true); setNotice('');
    try {
      const result = await api<{ playlist: SoundPlaylist }>(`/api/campaigns/${campaignId}/sounds/playlists/${draft.id}`, { method: 'PUT', body: JSON.stringify({ ...draft, archived }) });
      setDraft(result.playlist); setDirty(false); setNotice('Playlist salva. A fila em andamento não é modificada.'); onRefresh();
    } catch (error) { setNotice(`${errorMessage(error)} Sua edição foi mantida.`); onRefresh(); }
    finally { locked.current = false; setSaving(false); }
  }
  return <details className="sound-playlists"><summary>Playlists e fila de músicas</summary>
    <p className="sound-help">Playlists salvas são privadas do mestre. Iniciar copia a ordem para a fila da sala. Editar uma playlist não muda a fila em andamento.</p>
    {queue && <section className="sound-queue"><strong>Fila: {queue.name} · faixa {queue.index + 1}/{queue.assetIds.length}</strong><small>{queue.repeat ? 'Repete a lista' : 'Encerra na última faixa'} · transição {queue.transitionSeconds} s</small><div className="sound-actions"><button type="button" disabled={disabled} onClick={() => onCommand({ action: 'next' })}>Próxima faixa</button><button type="button" disabled={disabled} onClick={() => onCommand({ action: 'queue-clear' })}>Limpar próximas (mantém a atual)</button></div>
      <ol>{queue.assetIds.map((id, index) => index > queue.index && <li key={`${index}-${id}`}><span>{label(id)}</span><div className="sound-actions"><button type="button" aria-label={`Subir ${label(id)} na fila`} disabled={disabled || index <= queue.index + 1} onClick={() => onCommand({ action: 'queue-move', index, target: index - 1 })}>↑</button><button type="button" aria-label={`Descer ${label(id)} na fila`} disabled={disabled || index === queue.assetIds.length - 1} onClick={() => onCommand({ action: 'queue-move', index, target: index + 1 })}>↓</button><button type="button" disabled={disabled} onClick={() => onCommand({ action: 'queue-remove', index })}>Retirar</button></div></li>)}</ol>
    </section>}
    <label><input type="checkbox" checked={showArchived} onChange={event => setShowArchived(event.target.checked)}/> Mostrar playlists arquivadas</label>
    <label>Playlist<select disabled={saving} value={playlists.some(item => item.id === draft.id) ? draft.id : ''} onChange={event => select(event.target.value)}><option value="">Nova playlist</option>{playlists.filter(item => showArchived || !item.archived || item.id === draft.id).map(item => <option value={item.id} key={item.id}>{item.name}{item.archived ? ' (arquivada)' : ''}</option>)}</select></label>
    <form onSubmit={event => { event.preventDefault(); void save(); }}><fieldset disabled={saving}>
      <label>Nome da playlist<input maxLength={100} value={draft.name} onChange={event => edit({ name: event.target.value })}/></label>
      <label>Música para adicionar<select value={assetId} onChange={event => setAssetId(event.target.value)}><option value="">Selecione uma música</option>{musics.map(asset => <option value={asset.id} key={asset.id}>{asset.name}</option>)}</select></label><button type="button" disabled={!assetId || draft.assetIds.length >= 200} onClick={() => edit({ assetIds: [...draft.assetIds, assetId] })}>Adicionar à playlist</button>
      <ol className="sound-playlist-tracks">{draft.assetIds.map((id, index) => <li key={`${index}-${id}`}><span>{label(id)}</span><div className="sound-actions"><button type="button" aria-label={`Subir ${label(id)}`} disabled={!index} onClick={() => move(index, -1)}>↑</button><button type="button" aria-label={`Descer ${label(id)}`} disabled={index === draft.assetIds.length - 1} onClick={() => move(index, 1)}>↓</button><button type="button" onClick={() => edit({ assetIds: draft.assetIds.filter((_, at) => at !== index) })}>Remover</button></div></li>)}</ol>
      <label><input type="checkbox" checked={draft.repeat} onChange={event => edit({ repeat: event.target.checked })}/> Repetir a playlist inteira</label>
      <label>Crossfade entre faixas (0 a 15 segundos)<input type="number" min="0" max="15" step="0.5" value={draft.transitionSeconds} onChange={event => edit({ transitionSeconds: Number(event.target.value) })}/></label>
      <button type="submit" disabled={!dirty || !draft.name.trim() || !draft.assetIds.length}>{saving ? 'Salvando…' : 'Salvar playlist'}</button>
    </fieldset></form>
    <div className="sound-actions"><button type="button" disabled={disabled || saving || dirty || !draft.revision || draft.archived} onClick={() => onCommand({ action: 'playlist', playlistId: draft.id })}>Iniciar playlist na sala</button>{draft.revision > 0 && <button type="button" disabled={saving || dirty} onClick={() => void save(!draft.archived)}>{draft.archived ? 'Restaurar playlist' : 'Arquivar playlist'}</button>}<button type="button" disabled={saving} onClick={() => select('')}>Nova playlist</button></div>
    {draft.revision > 0 && <button type="button" disabled={saving} onClick={() => select(draft.id)}>Recarregar playlist salva</button>}
    {notice && <p role="status" className="sound-notice">{notice}</p>}
  </details>;
}
