import type { Dispatch, SetStateAction } from 'react';
import type { CharacterSheet } from '@mesa-viva/protocol';

type Props = { sheet: CharacterSheet; setSheet: Dispatch<SetStateAction<CharacterSheet>> };
type Item = CharacterSheet['inventory'][number];
type Resource = CharacterSheet['resources'][number];
const nonnegative = (value: string) => Math.max(0, Number(value) || 0);

export function InventorySheet({ sheet, setSheet }: Props) {
  function update(id: string, change: Partial<Item>) {
    setSheet(current => ({ ...current, inventory: current.inventory.map(item => item.id === id ? { ...item, ...change } : item) }));
  }
  function addItem() {
    const item: Item = { id: crypto.randomUUID(), name: '', quantity: 1, equipped: false, attuned: false, notes: '' };
    setSheet(current => ({ ...current, inventory: [...current.inventory, item] }));
  }
  function removeItem(item: Item) {
    if (!window.confirm(`Remover ${item.name || 'este item'} do inventário?`)) return;
    setSheet(current => ({ ...current, inventory: current.inventory.filter(entry => entry.id !== item.id) }));
  }
  return <section className="inventory-sheet">
    <section className="sheet-currency">{([['copper', 'PC'], ['silver', 'PP'], ['electrum', 'PE'], ['gold', 'PO'], ['platinum', 'PL']] as const).map(([key, label]) => <label key={key}>{label}<input type="number" min="0" step="1" value={sheet.currency[key]} onChange={event => { const value = Math.round(nonnegative(event.target.value)); setSheet(current => ({ ...current, currency: { ...current.currency, [key]: value } })); }}/></label>)}</section>
    <div className="inventory-heading"><h3>Itens</h3><span>Sintonizados: {sheet.inventory.filter(item => item.attuned && item.quantity > 0).length}</span></div>
    {sheet.inventory.length === 0 && <p className="spell-empty">Adicione equipamentos, armas, munição e outros itens do personagem.</p>}
    <div className="inventory-cards">{sheet.inventory.map(item => <details className="spell-card" key={item.id} open>
      <summary>{item.name || 'Novo item'} · {item.quantity} un.</summary>
      <div className="spell-card-body">
        <div className="spell-fields">
          <label>Nome<input maxLength={120} value={item.name} onChange={event => update(item.id, { name: event.target.value })}/></label>
          <label>Quantidade<input type="number" min="0" max="99999" step="1" value={item.quantity} onChange={event => update(item.id, { quantity: Math.round(nonnegative(event.target.value)) })}/></label>
        </div>
        <div className="spell-flags"><label className="sheet-check"><input type="checkbox" checked={item.equipped} onChange={event => update(item.id, { equipped: event.target.checked })}/>Equipado</label><label className="sheet-check"><input type="checkbox" checked={item.attuned} onChange={event => update(item.id, { attuned: event.target.checked })}/>Sintonizado</label></div>
        <label>Descrição e propriedades<textarea maxLength={3000} value={item.notes} onChange={event => update(item.id, { notes: event.target.value })}/></label>
        <button type="button" className="spell-remove" onClick={() => removeItem(item)}>Remover item</button>
      </div>
    </details>)}</div>
    <button type="button" className="spell-add" onClick={addItem} disabled={sheet.inventory.length >= 200}>＋ Adicionar item</button>
    <section className="sheet-full-text"><label>Equipamento — anotações<textarea value={sheet.equipment} onChange={event => setSheet(current => ({ ...current, equipment: event.target.value }))}/></label><label>Tesouro<textarea value={sheet.treasure} onChange={event => setSheet(current => ({ ...current, treasure: event.target.value }))}/></label>{sheet.alliesAndTreasure && <label>Registro anterior de aliados e tesouros<textarea value={sheet.alliesAndTreasure} onChange={event => setSheet(current => ({ ...current, alliesAndTreasure: event.target.value }))}/></label>}</section>
  </section>;
}

export function ResourceSheet({ sheet, setSheet }: Props) {
  function update(id: string, change: Partial<Resource>) {
    setSheet(current => ({ ...current, resources: current.resources.map(resource => {
      if (resource.id !== id) return resource;
      const next = { ...resource, ...change };
      return { ...next, current: Math.max(0, Math.min(next.maximum, next.current)) };
    }) }));
  }
  function addResource() {
    const resource: Resource = { id: crypto.randomUUID(), name: '', maximum: 1, current: 1, recovery: 'manual', notes: '' };
    setSheet(current => ({ ...current, resources: [...current.resources, resource] }));
  }
  function restore(resource: Resource) {
    if (window.confirm(`Restaurar todos os usos de ${resource.name || 'este recurso'}?`)) update(resource.id, { current: resource.maximum });
  }
  function remove(resource: Resource) {
    if (window.confirm(`Remover ${resource.name || 'este recurso'}?`)) setSheet(current => ({ ...current, resources: current.resources.filter(item => item.id !== resource.id) }));
  }
  return <section className="inventory-sheet">
    <div className="inventory-heading"><h3>Recursos e cargas</h3></div>
    <p className="spell-empty">Cadastre habilidades, cargas e contadores. O descanso é uma referência; restaure os usos quando decidir.</p>
    <div className="inventory-cards">{sheet.resources.map(resource => <details className="spell-card" key={resource.id} open>
      <summary>{resource.name || 'Novo recurso'} · {resource.current}/{resource.maximum} disponíveis</summary>
      <div className="spell-card-body"><div className="spell-fields">
        <label>Nome<input maxLength={120} value={resource.name} onChange={event => update(resource.id, { name: event.target.value })}/></label>
        <label>Usos máximos<input type="number" min="0" max="99999" step="1" value={resource.maximum} onChange={event => update(resource.id, { maximum: Math.round(nonnegative(event.target.value)) })}/></label>
        <label>Usos disponíveis<input type="number" min="0" max={resource.maximum} step="1" value={resource.current} onChange={event => update(resource.id, { current: Math.round(nonnegative(event.target.value)) })}/></label>
        <label>Recuperação<select value={resource.recovery} onChange={event => update(resource.id, { recovery: event.target.value as Resource['recovery'] })}><option value="manual">Manual / outra</option><option value="short-rest">Descanso curto</option><option value="long-rest">Descanso longo</option></select></label>
      </div><label>Descrição e condições de uso<textarea maxLength={3000} value={resource.notes} onChange={event => update(resource.id, { notes: event.target.value })}/></label>
      <div className="resource-actions"><button type="button" className="spell-add" disabled={resource.current <= 0} onClick={() => update(resource.id, { current: resource.current - 1 })}>Gastar 1 uso</button><button type="button" className="spell-add" disabled={resource.current >= resource.maximum} onClick={() => restore(resource)}>Restaurar usos</button><button type="button" className="spell-remove" onClick={() => remove(resource)}>Remover recurso</button></div></div>
    </details>)}</div>
    <button type="button" className="spell-add" disabled={sheet.resources.length >= 100} onClick={addResource}>＋ Adicionar recurso</button>
  </section>;
}
