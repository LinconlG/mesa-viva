import { useEffect, useRef, useState } from 'react';
import type { SoundAsset, SoundCommand } from '@mesa-viva/protocol';
import { api, errorMessage } from './api';

const labels = { music: 'Música', ambient: 'Ambiente contínuo', effect: 'Efeito curto' };
export function SoundLibrary({ campaignId, assets, disabled, repeatMusic, transitionSeconds, onCommand, onPreview, onRefresh }: { campaignId: string; assets: SoundAsset[]; disabled: boolean; repeatMusic: boolean; transitionSeconds: number; onCommand: (change: Omit<SoundCommand, 'commandId' | 'revision'>) => void; onPreview: (id: string) => void; onRefresh: () => void }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [archived, setArchived] = useState(false);
  const [editing, setEditing] = useState<SoundAsset | null>(null);
  const [tags, setTags] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const locked = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
  const query = normalize(search.trim());
  const visible = assets.filter(asset => Boolean(asset.archived) === archived && (category === 'all' || asset.kind === category) && (!query || normalize(`${asset.name} ${(asset.tags ?? []).join(' ')}`).includes(query))).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const visibleIds = visible.map(asset => asset.id).join('|');
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const cards = Array.from(list.querySelectorAll<HTMLElement>('article')).slice(0, 2);
    function resize() {
      const heights = cards.map(card => card.getBoundingClientRect().height);
      const gap = Number.parseFloat(getComputedStyle(list!).rowGap) || 0;
      const height = Math.ceil(Math.max(360, (heights[0] ?? 230) + (heights[1] ?? heights[0] ?? 230) + gap)) + 2;
      const value = `${height}px`;
      if (list!.style.getPropertyValue('--sound-library-height') !== value) list!.style.setProperty('--sound-library-height', value);
    }
    resize();
    const observer = new ResizeObserver(resize);
    cards.forEach(card => observer.observe(card));
    return () => observer.disconnect();
  }, [visibleIds]);
  function select(asset: SoundAsset | null) {
    if (dirty && !window.confirm('Descartar os ajustes do áudio ainda não salvos?')) return;
    setEditing(asset); setTags((asset?.tags ?? []).join(', ')); setDirty(false); setNotice('');
  }
  async function save() {
    if (!editing || locked.current || !editing.name.trim()) return;
    locked.current = true; setSaving(true); setNotice('');
    try {
      const result = await api<{ asset: SoundAsset }>(`/api/campaigns/${campaignId}/sounds/assets/${editing.id}`, { method: 'PATCH', body: JSON.stringify({ ...editing, archived: Boolean(editing.archived), tags: [...new Set(tags.split(',').map(value => value.trim()).filter(Boolean))] }) });
      setEditing(result.asset); setTags((result.asset.tags ?? []).join(', ')); setDirty(false); setNotice('Áudio atualizado. O arquivo original foi preservado.'); onRefresh();
    } catch (error) { setNotice(errorMessage(error)); onRefresh(); }
    finally { locked.current = false; setSaving(false); }
  }
  return <section className="sound-library-organizer" aria-label="Biblioteca de áudio">
    <h3>Biblioteca de áudio</h3><label>Buscar por nome ou etiqueta<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Ex.: combate, chuva, taverna"/></label>
    <label>Categoria<select value={category} onChange={event => setCategory(event.target.value)}><option value="all">Todas</option>{Object.entries(labels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
    <label><input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)}/> Mostrar somente arquivados</label><small>{visible.length} de {assets.length} áudio(s)</small>
    <div ref={listRef} className="sound-library-list" role="region" aria-label="Lista rolável de áudios" tabIndex={0}>{visible.map(asset => <article key={asset.id}><strong>{asset.name}</strong><small>{labels[asset.kind]} · {Math.floor(asset.duration / 60)}:{String(Math.floor(asset.duration % 60)).padStart(2, '0')} · {(asset.bytes / 1024 / 1024).toFixed(1)} MB</small>{Boolean(asset.tags?.length) && <small>Etiquetas: {asset.tags!.join(', ')}</small>}<div className="sound-actions"><button type="button" onClick={() => onPreview(asset.id)}>Prévia privada</button><button type="button" disabled={saving} onClick={() => select(asset)}>Editar / {asset.archived ? 'restaurar' : 'arquivar'}</button>{!asset.archived && <><button type="button" disabled={disabled} onClick={() => onCommand({ action: asset.kind === 'music' ? 'music' : 'effect', assetId: asset.id, loop: asset.kind === 'music' ? repeatMusic : asset.kind === 'ambient', transitionSeconds })}>{asset.kind === 'effect' ? 'Disparar na sala' : 'Tocar na sala'}</button>{asset.kind === 'music' && <button type="button" disabled={disabled} onClick={() => onCommand({ action: 'enqueue', assetId: asset.id, transitionSeconds })}>Adicionar à fila</button>}</>}</div></article>)}</div>
    {!visible.length && <p className="sound-help">Nenhum áudio corresponde aos filtros.</p>}
    {editing && <form className="sound-asset-editor" onSubmit={event => { event.preventDefault(); void save(); }}><fieldset disabled={saving}><strong>Ajustes do áudio</strong><label>Nome<input maxLength={100} value={editing.name} onChange={event => { setEditing({ ...editing, name: event.target.value }); setDirty(true); }}/></label><label>Categoria<select value={editing.kind} onChange={event => { setEditing({ ...editing, kind: event.target.value as SoundAsset['kind'] }); setDirty(true); }}>{Object.entries(labels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label><label>Etiquetas, separadas por vírgula<input maxLength={820} value={tags} onChange={event => { setTags(event.target.value); setDirty(true); }}/></label><label><input type="checkbox" checked={Boolean(editing.archived)} onChange={event => { setEditing({ ...editing, archived: event.target.checked }); setDirty(true); }}/> Arquivado (ocultar sem apagar arquivo)</label><p className="sound-help">Para arquivar ou mudar categoria, retire o áudio da reprodução/fila e das playlists ativas. Renomear e etiquetar não interrompe o som atual.</p><button type="submit" disabled={!dirty || !editing.name.trim()}>Salvar ajustes</button><button type="button" onClick={() => select(assets.find(asset => asset.id === editing.id) ?? null)}>Recarregar ajustes salvos</button><button type="button" onClick={() => select(null)}>Fechar editor</button></fieldset></form>}
    {notice && <p role="status" className="sound-notice">{notice}</p>}
  </section>;
}
