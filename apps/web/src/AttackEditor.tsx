import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CharacterSheet, CharacterAttack, DamageDice, SpellRoll } from '@mesa-viva/protocol';
import { attackModifier, castingMetrics, combatAbilities, damageDiceSides, damageFormula, damageTypes } from '@mesa-viva/domain';
import './sheet-actions.css';
const signed = (value: number) => `${value >= 0 ? '+' : ''}${value}`;
const numeric = (value: string, min = -10000, max = 10000) => Math.max(min, Math.min(max, Math.trunc(Number(value)) || 0));
export const emptyDamage = (): DamageDice => ({ count: 1, die: 6, type: '', bonus: 0, ability: '' });
export const emptySpellRoll = (): SpellRoll => ({ kind: 'none', available: true, attackBonus: 0, saveAbility: 'dexterity', damage: [] });

export function DamageEditor({ value, onChange, spellLevel, healing = false }: { value: DamageDice[]; spellLevel?: number; healing?: boolean; onChange: (value: DamageDice[]) => void }) {
  function edit(index: number, change: Partial<DamageDice>) { onChange(value.map((item, i) => i === index ? { ...item, ...change } : item)); }
  return <section className="damage-editor"><h4>Dados de dano / cura</h4>{value.map((part, index) => <div className="damage-component" key={index}>
    <label>Quantidade<input type="number" min="0" max="50" value={part.count} onChange={event => edit(index, { count: numeric(event.target.value, 0, 50) })}/></label>
    <label>Dado<select value={part.die} onChange={event => edit(index, { die: Number(event.target.value) as DamageDice['die'] })}>{damageDiceSides.map(die => <option key={die} value={die}>d{die}</option>)}</select></label>
    {!healing && <label>Tipo de dano<select value={part.type} onChange={event => edit(index, { type: event.target.value as DamageDice['type'] })}><option value="">Sem tipo / cura</option>{damageTypes.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
    <label>Atributo somado<select value={part.linkedAbility ? "linked" : part.ability} onChange={event => edit(index, { linkedAbility: event.target.value === "linked", ability: event.target.value === "linked" ? "" : event.target.value as DamageDice['ability'] })}><option value="">Não somar atributo</option><option value="linked">{spellLevel === undefined ? "Usar atributo do ataque" : "Usar atributo de conjuração"}</option>{combatAbilities.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label>Bônus fixo<input type="number" min="-10000" max="10000" value={part.bonus} onChange={event => edit(index, { bonus: numeric(event.target.value) })}/></label>
    {spellLevel !== undefined && (spellLevel === 0 ? <label className="sheet-check"><input type="checkbox" checked={part.cantripScaling ?? false} onChange={e => edit(index, { cantripScaling: e.target.checked })}/>Adicionar os dados base nos níveis 5, 11 e 17</label> : <label>Dados adicionais por círculo acima do original<input type="number" min="0" max="50" value={part.upcastDice ?? 0} onChange={e => edit(index, { upcastDice: numeric(e.target.value, 0, 50) })}/></label>)}
    <button type="button" onClick={() => onChange(value.filter((_, i) => i !== index))}>Remover dado</button>
  </div>)}<button type="button" disabled={value.length >= 8} onClick={() => onChange([...value, emptyDamage()])}>＋ Adicionar dano / cura</button><small>Use quantidade 0 para valor fixo. Proficiência não é somada ao dano. Até 8 componentes, sujeitos ao limite de 100 dados por rolagem.</small></section>;
}

export function CombatAttacks({ sheet, setSheet }: { sheet: CharacterSheet; setSheet: Dispatch<SetStateAction<CharacterSheet>> }) {
  const attacks = sheet.combatAttacks ?? [];
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  function edit(id: string, change: Partial<CharacterAttack>) { setSheet(current => ({ ...current, combatAttacks: (current.combatAttacks ?? []).map(item => item.id === id ? { ...item, ...change } : item) })); }
  function add() {
    const attack: CharacterAttack = { id: crypto.randomUUID(), name: '', available: true, ability: 'strength', proficient: true, attackBonus: 0, range: '', notes: '', damage: [{ ...emptyDamage(), ability: '', linkedAbility: true, type: 'slashing' }] };
    setExpanded(current => ({ ...current, [attack.id]: true }));
    setSheet(current => ({ ...current, combatAttacks: [...(current.combatAttacks ?? []), attack] }));
  }
  return <section className="sheet-actions"><div className="sheet-action-heading"><h3>Ataques cadastrados</h3><button type="button" disabled={attacks.length >= 100} onClick={add}>＋ Adicionar ataque</button></div>
    <p>Escolha o atributo apropriado para a arma (incluindo acuidade), a proficiência e seus bônus. Salve a ficha para usar o ataque no painel de dados.</p>
    {attacks.map(attack => <details className="sheet-action-card" key={attack.id} open={expanded[attack.id] ?? false} onToggle={event => { const open = event.currentTarget.open; setExpanded(current => current[attack.id] === open ? current : { ...current, [attack.id]: open }); }}><summary>{attack.name || 'Novo ataque'} · acerto {signed(attackModifier(sheet, attack))} · {damageFormula(sheet, attack.damage.map(part => part.linkedAbility ? { ...part, ability: attack.ability } : part))}</summary><div className="sheet-action-content">
      <div className="sheet-action-fields"><label>Nome<input value={attack.name} maxLength={120} onChange={event => edit(attack.id, { name: event.target.value })}/></label><label>Atributo do acerto<select value={attack.ability} onChange={event => { const ability = event.target.value as CharacterAttack['ability']; edit(attack.id, { ability, damage: attack.damage.map(part => part.ability === attack.ability ? { ...part, ability } : part) }); }}><option value="">Nenhum</option>{combatAbilities.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Bônus adicional de acerto<input type="number" value={attack.attackBonus} onChange={event => edit(attack.id, { attackBonus: numeric(event.target.value) })}/></label><label>Alcance<input value={attack.range} maxLength={200} placeholder="Ex.: 1,5 m; 24/96 m" onChange={event => edit(attack.id, { range: event.target.value })}/></label></div>
      <div className="spell-flags"><label className="sheet-check"><input type="checkbox" checked={attack.proficient} onChange={event => edit(attack.id, { proficient: event.target.checked })}/>Somar proficiência no acerto</label><label className="sheet-check"><input type="checkbox" checked={attack.available} onChange={event => edit(attack.id, { available: event.target.checked })}/>Disponível no painel de dados</label></div>
      <label>Crítico no d20<select value={attack.criticalFrom ?? 20} onChange={event => edit(attack.id, { criticalFrom: Number(event.target.value) as 18 | 19 | 20 })}><option value="20">20 · padrão</option><option value="19">19–20 · crítico aprimorado</option><option value="18">18–20 · crítico superior</option></select></label><small>Amplie a margem somente se uma característica permitir. Acerto e dano serão rolados juntos; dados adicionais de dano também dobram no crítico.</small>
      <output>Acerto: 1d20 {signed(attackModifier(sheet, attack))} · dano: {damageFormula(sheet, attack.damage.map(part => part.linkedAbility ? { ...part, ability: attack.ability } : part))}</output>
      <DamageEditor value={attack.damage} onChange={damage => edit(attack.id, { damage })}/>
      <label>Observações<textarea value={attack.notes} maxLength={3000} onChange={event => edit(attack.id, { notes: event.target.value })}/></label>
      <button type="button" className="spell-remove" onClick={() => { if (window.confirm(`Remover ${attack.name || 'este ataque'}?`)) setSheet(current => ({ ...current, combatAttacks: (current.combatAttacks ?? []).filter(item => item.id !== attack.id) })); }}>Remover ataque</button>
    </div></details>)}
    {!attacks.length && <p>Nenhum ataque cadastrado. Adicione uma arma ou ataque especial.</p>}
  </section>;
}

export function SpellRollEditor({ sheet, value, onChange, level }: { sheet: CharacterSheet; value: SpellRoll | undefined; level: number; onChange: (value: SpellRoll) => void }) {
  const roll = value ?? emptySpellRoll();
  const metrics = castingMetrics(sheet, roll);
  const edit = (change: Partial<SpellRoll>) => onChange({ ...roll, ...change });
  const ability = roll.ability || sheet.spellcasting.ability;
  return <section className="sheet-actions"><h4>Rolagem desta magia</h4>
    <label>Como a magia funciona?<select value={roll.kind} onChange={e => edit({ kind: e.target.value as SpellRoll['kind'] })}><option value="none">Não usar no painel</option><option value="attack">Ataque mágico · acerto + dano por ataque</option><option value="save">Resistência do alvo · com ou sem dano</option><option value="damage">Dano direto · sem acerto</option><option value="healing">Cura</option><option value="effect">Efeito sem dados</option></select></label>
    {roll.kind !== 'none' && <>
      <label className="sheet-check"><input type="checkbox" checked={roll.available} onChange={e => edit({ available: e.target.checked })}/>Mostrar no painel de dados</label>
      <label>Atributo de conjuração desta magia<select value={roll.ability ?? ''} onChange={e => edit({ ability: e.target.value as NonNullable<SpellRoll['ability']> })}><option value="">Usar o atributo geral da ficha</option>{combatAbilities.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      {!ability && sheet.spellcasting.automaticBonuses && <p role="status">Escolha o atributo de conjuração para calcular acerto, CD ou cura vinculada.</p>}
      {level > 0 && <label>Disponibilidade<select value={roll.preparation ?? 'known'} onChange={e => edit({ preparation: e.target.value as NonNullable<SpellRoll['preparation']> })}><option value="known">Magia conhecida · não exige preparação</option><option value="prepared">Exige marcar Preparada</option><option value="always">Sempre preparada</option></select></label>}
      {roll.kind === 'attack' && <div className="sheet-action-fields"><label>Bônus extra de acerto<input type="number" value={roll.attackBonus} onChange={e => edit({ attackBonus: numeric(e.target.value) })}/></label><label>Quantidade de ataques / raios no nível base<input type="number" min="1" max="20" value={roll.attacks ?? 1} onChange={e => edit({ attacks: numeric(e.target.value, 1, 20) })}/></label>{level === 0 ? <label className="sheet-check"><input type="checkbox" checked={roll.cantripAttacks ?? false} onChange={e => edit({ cantripAttacks: e.target.checked })}/>Mais um raio nos níveis 5, 11 e 17 (Rajada Mística)</label> : <label>Raios adicionais por círculo superior<input type="number" min="0" max="10" value={roll.upcastAttacks ?? 0} onChange={e => edit({ upcastAttacks: numeric(e.target.value, 0, 10) })}/></label>}<p>Cadastre abaixo o dano de UM ataque. Cada raio recebe seu próprio d20 e crítico; alvos são escolhidos na mesa.</p></div>}
      {roll.kind === 'save' && <><label>Resistência exigida<select value={roll.saveAbility} onChange={e => edit({ saveAbility: e.target.value as SpellRoll['saveAbility'] })}>{combatAbilities.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label><label>Bônus extra de CD<input type="number" value={roll.saveBonus ?? 0} onChange={e => edit({ saveBonus: numeric(e.target.value, -99, 99) })}/></label><label>Quando o alvo passa na resistência<select value={roll.onSave ?? 'none'} onChange={e => edit({ onSave: e.target.value as NonNullable<SpellRoll['onSave']> })}><option value="none">Nenhum efeito</option><option value="half">Metade do dano</option><option value="description">Outro efeito · consultar descrição</option></select></label><output>CD {metrics.saveDC} · o alvo realiza a resistência. Sem dano? Não adicione dados abaixo.</output></>}
      {roll.kind === 'attack' && <output>Acerto: 1d20 {signed(metrics.attackBonus + roll.attackBonus)}</output>}
      {roll.kind !== 'effect' && <DamageEditor value={roll.damage} spellLevel={level} healing={roll.kind === 'healing'} onChange={damage => edit({ damage })}/>}
      <small>Use os dados do círculo original. Só some atributo ao dano/cura quando a descrição permitir. Progressão de raios e de dano são independentes; marque apenas a regra da magia.</small>
    </>}
  </section>;
}
