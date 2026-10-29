import { useEffect, useState } from 'react';
import type { CharacterSummary } from '@mesa-viva/protocol';
import { api, errorMessage } from './api';
import { CharacterSheetDialog } from './CharacterSheetDialog';

export function NpcTemplatesPanel({ campaignId, disabled, demo, notify }: { campaignId: string; disabled: boolean; demo: boolean; notify: (message: string) => void }) {
  const [templates, setTemplates] = useState<CharacterSummary[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [rename, setRename] = useState('');
  const editing = templates.find(template => template.id === editingId);
  useEffect(() => {
    let current = true;
    setTemplates([]); setEditingId(''); setName('');
    if (!demo) api<{ templates: CharacterSummary[] }>(`/api/campaigns/${campaignId}/npc-templates`).then(result => { if (current) setTemplates(result.templates); }).catch(error => { if (current) notify(errorMessage(error)); });
    return () => { current = false; };
  }, [campaignId, demo]);
  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true);
    try {
      const result = await api<{ character: CharacterSummary }>(`/api/campaigns/${campaignId}/npc-templates`, { method: 'POST', body: JSON.stringify({ name }) });
      setTemplates(current => [...current, result.character]); setEditingId(result.character.id); setRename(result.character.name); setName('');
    } catch (error) { notify(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function renameTemplate() {
    if (!editing) return;
    setBusy(true);
    try {
      const result = await api<{ character: CharacterSummary }>(`/api/npc-templates/${editing.id}`, { method: 'PATCH', body: JSON.stringify({ name: rename }) });
      setTemplates(current => current.map(template => template.id === editing.id ? result.character : template)); notify('Nome do modelo atualizado');
    } catch (error) { notify(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function remove(template: CharacterSummary) {
    if (!window.confirm(`Excluir o modelo “${template.name}”? As criaturas já criadas serão mantidas.`)) return;
    setBusy(true);
    try { await api(`/api/npc-templates/${template.id}`, { method: 'DELETE' }); setTemplates(current => current.filter(item => item.id !== template.id)); if (editingId === template.id) setEditingId(''); }
    catch (error) { notify(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <section className="characters-panel npc-template-panel">
    <div className="section-heading"><div><p className="eyebrow">Criaturas reutilizáveis</p><h3>Modelos de NPC</h3></div><span>{templates.length}</span></div>
    <p className="npc-template-help">Prepare a ficha do modelo e crie cópias na ferramenta Tokens de uma cena. Cada criatura terá PV e recursos próprios.</p>
    {demo ? <p className="npc-template-help">Os modelos estão disponíveis na campanha local.</p> : <>
      <form className="character-create" onSubmit={create}><input aria-label="Nome do modelo de NPC" value={name} maxLength={60} onChange={event => setName(event.target.value)} placeholder="Ex.: Goblin, Guarda, Lobo"/><button disabled={disabled || busy || name.trim().length < 2}>Criar modelo</button></form>
      <div className="character-list">{templates.map(template => <article key={template.id}><strong>{template.name}</strong><button type="button" className="character-sheet-button" disabled={disabled || busy} onClick={() => { setEditingId(template.id); setRename(template.name); }}>Editar modelo</button><button type="button" className="spell-remove" disabled={disabled || busy} onClick={() => void remove(template)}>Excluir</button></article>)}</div>
      {editing && <><div className="npc-rename"><label>Nome do modelo<input value={rename} maxLength={60} disabled={disabled || busy} onChange={event => setRename(event.target.value)}/></label><button type="button" className="character-sheet-button" disabled={disabled || busy || rename.trim().length < 2} onClick={() => void renameTemplate()}>Salvar nome</button></div><CharacterSheetDialog key={editing.id} character={editing} sheetPath={`/api/npc-templates/${editing.id}/sheet`} onClose={() => setEditingId('')}/></>}
    </>}
  </section>;
}
