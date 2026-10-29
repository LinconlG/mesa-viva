import { useEffect, useState } from 'react';
import type { SceneLight, SceneSummary } from '@mesa-viva/protocol';

const emptyLight: SceneLight = { id: '', name: '', tokenId: null, x: .5, y: .5, brightMeters: 6, dimMeters: 12, enabled: true };
export function LightingEditor({ scene, busy, pickedPoint, positioning, onPositioning, onAmbient, onSave, onDelete }: {
  scene: SceneSummary; busy: boolean; pickedPoint: { x: number; y: number } | null; positioning: boolean;
  onPositioning: (enabled: boolean) => void; onAmbient: (ambient: string) => void; onSave: (source: SceneLight) => Promise<boolean>; onDelete: (id: string) => void;
}) {
  const [draft, setDraft] = useState<SceneLight>(emptyLight);
  useEffect(() => { if (pickedPoint) setDraft(current => ({ ...current, ...pickedPoint, tokenId: null })); }, [pickedPoint]);
  const sources = scene.lighting?.sources ?? [];
  const valid = draft.name.trim().length > 0 && draft.brightMeters >= 0 && draft.dimMeters > 0 && draft.dimMeters <= 1000 && draft.brightMeters <= draft.dimMeters;
  async function save() { if (await onSave(draft)) { setDraft(emptyLight); onPositioning(false); } }
  return <div className="scene-editor-section lighting-editor">
    <fieldset className="scene-editor-fieldset" disabled={busy || scene.layers.lighting.locked}>
      <label>Luz ambiente<select value={scene.lighting?.ambient ?? 'bright'} onChange={event => onAmbient(event.target.value)}><option value="bright">Luz plena</option><option value="dim">Penumbra</option><option value="dark">Escuridão</option></select></label>
      <p className="scene-editor-help">A iluminação afeta a visão individual. Configure o alcance de visão no escuro em Névoa → Token observador. Regiões reveladas manualmente prevalecem.</p>
      <div className="scene-token-list">{sources.map(source => <button type="button" key={source.id} className={draft.id === source.id ? 'selected' : ''} onClick={() => { setDraft(source); onPositioning(false); }}><span>✦</span><strong>{source.name}</strong><small>{source.enabled ? 'Acesa' : 'Apagada'}</small></button>)}</div>
      <button type="button" className="scene-upload-button" onClick={() => { setDraft(emptyLight); onPositioning(false); }}>Nova fonte de luz</button>
      <div className="scene-token-editor">
        <strong>{draft.id ? 'Editar fonte' : 'Adicionar fonte'}</strong>
        <label>Nome<input value={draft.name} maxLength={80} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder="Ex.: Tocha, braseiro"/></label>
        <label>Vinculada a<select value={draft.tokenId ?? ''} onChange={event => { setDraft({ ...draft, tokenId: event.target.value || null }); onPositioning(false); }}><option value="">Posição fixa no mapa</option>{scene.tokens.map(token => <option key={token.id} value={token.id}>{token.name}</option>)}</select></label>
        {!draft.tokenId && <><button type="button" className="scene-upload-button" onClick={() => onPositioning(!positioning)}>{positioning ? 'Cancelar marcação' : 'Marcar posição no mapa'}</button><div className="scene-field-pair"><label>Posição X (%)<input type="number" min="0" max="100" step="0.1" value={Math.round(draft.x * 1000) / 10} onChange={event => setDraft({ ...draft, x: Math.max(0, Math.min(1, Number(event.target.value) / 100)) })}/></label><label>Posição Y (%)<input type="number" min="0" max="100" step="0.1" value={Math.round(draft.y * 1000) / 10} onChange={event => setDraft({ ...draft, y: Math.max(0, Math.min(1, Number(event.target.value) / 100)) })}/></label></div></>}
        <div className="scene-field-pair"><label>Luz plena (m)<input type="number" min="0" max="1000" step="0.5" value={draft.brightMeters} onChange={event => setDraft({ ...draft, brightMeters: Number(event.target.value) })}/></label><label>Alcance total (m)<input type="number" min="0.1" max="1000" step="0.5" value={draft.dimMeters} onChange={event => setDraft({ ...draft, dimMeters: Number(event.target.value) })}/></label></div>
        <p className="scene-editor-help">Exemplo: plena até 6 m e total de 12 m gera penumbra entre 6 e 12 m.</p>
        <label className="workspace-snap"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })}/> Fonte acesa</label>
        <button type="button" className="scene-upload-button" disabled={!valid || (!draft.id && sources.length >= 30)} onClick={() => void save()}>Salvar fonte</button>
        {draft.id && <button type="button" className="scene-delete-token" onClick={() => { if (window.confirm(`Remover a fonte “${draft.name}”?`)) { onDelete(draft.id); setDraft(emptyLight); onPositioning(false); } }}>Remover fonte</button>}
      </div>
    </fieldset>
    {positioning && <p className="scene-editor-help">Clique no mapa para definir a posição. Depois, salve a fonte.</p>}
    {scene.layers.lighting.locked && <p className="scene-editor-help">Desbloqueie Iluminação e névoa e salve para alterar as luzes.</p>}
  </div>;
}
