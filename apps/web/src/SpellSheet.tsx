import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { AbilityKey, CharacterSheet, CharacterSpell } from '@mesa-viva/protocol';

import { castingMetrics } from '@mesa-viva/domain';
import { SpellRollEditor, emptySpellRoll } from './AttackEditor';
type Spellcasting = CharacterSheet['spellcasting'];
const abilities: Array<[AbilityKey, string]> = [['strength', 'Força'], ['dexterity', 'Destreza'], ['constitution', 'Constituição'], ['intelligence', 'Inteligência'], ['wisdom', 'Sabedoria'], ['charisma', 'Carisma']];
const levelLabel = (level: number) => level === 0 ? 'Truques' : `${level}º círculo`;

export function SpellSheet({ sheet, setSheet }: { sheet: CharacterSheet; setSheet: Dispatch<SetStateAction<CharacterSheet>> }) {
  const [selectedLevel, setSelectedLevel] = useState(0);
  const casting = sheet.spellcasting;
  const metrics = castingMetrics(sheet);
  function update(change: Partial<Spellcasting> | ((current: Spellcasting) => Partial<Spellcasting>)) {
    setSheet(current => ({ ...current, spellcasting: { ...current.spellcasting, ...(typeof change === 'function' ? change(current.spellcasting) : change) } }));
  }
  const visibleLevels = [...new Set([
    ...casting.activeLevels, ...casting.spells.map(spell => spell.level),
    ...casting.levels.filter(entry => entry.spells.trim()).map(entry => entry.level),
    ...casting.slots.filter(slot => slot.maximum > 0 || slot.expended > 0).map(slot => slot.level)
  ])].sort((a, b) => a - b);
  function addLevel() {
    update(current => ({ activeLevels: [...new Set([...current.activeLevels, selectedLevel])] }));
  }
  function addSpell(level: number) {
    const spell: CharacterSpell = {
      id: crypto.randomUUID(), level, name: '', school: '', castingTime: '', range: '', duration: '',
      components: { verbal: false, somatic: false, material: false, materials: '' },
      ritual: false, concentration: false, prepared: false, description: '', higherLevels: '', roll: emptySpellRoll()
    };
    update(current => ({ spells: [...current.spells, spell] }));
  }
  function editSpell(id: string, change: Partial<CharacterSpell>) {
    update(current => ({ spells: current.spells.map(spell => spell.id === id ? { ...spell, ...change } : spell) }));
  }
  function removeSpell(spell: CharacterSpell) {
    if (!window.confirm(`Remover ${spell.name || 'esta magia'} da ficha?`)) return;
    update(current => ({ spells: current.spells.filter(item => item.id !== spell.id) }));
  }
  function removeLevel(level: number) {
    if (!window.confirm(`Remover ${levelLabel(level).toLowerCase()} e todos os registros deste grupo?`)) return;
    update(current => ({
      activeLevels: current.activeLevels.filter(item => item !== level), spells: current.spells.filter(item => item.level !== level),
      slots: current.slots.map(slot => slot.level === level ? { ...slot, maximum: 0, expended: 0 } : slot),
      levels: current.levels.map(entry => entry.level === level ? { ...entry, spells: '' } : entry)
    }));
  }

  return <section className="spell-sheet">
    <div className="spell-sheet-heading">
      <div><p className="eyebrow">Ficha de magias</p><h3>Conjuração</h3></div>
      <label>Classe conjuradora<input value={casting.className} onChange={event => update({ className: event.target.value })}/></label>
      <label>Atributo de conjuração<select value={casting.ability} onChange={event => update({ ability: event.target.value as AbilityKey | '' })}><option value="">Selecione o atributo</option>{abilities.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>CD<input type="number" value={metrics.saveDC} readOnly={Boolean(casting.automaticBonuses)} onChange={event => update({ saveDC: Number(event.target.value) })}/></label>
      <label>Ataque mágico<input type="number" value={metrics.attackBonus} readOnly={Boolean(casting.automaticBonuses)} onChange={event => update({ attackBonus: Number(event.target.value) })}/></label>
    </div>
    <label className="sheet-check"><input type="checkbox" checked={Boolean(casting.automaticBonuses)} onChange={event => update({ automaticBonuses: event.target.checked })}/>Calcular ataque e CD pelo atributo conjurador + proficiência</label>
    <div className="spell-add-level">
      <label>Grupo de magias<select value={selectedLevel} onChange={event => setSelectedLevel(Number(event.target.value))}>{Array.from({ length: 10 }, (_, level) => <option key={level} value={level}>{levelLabel(level)}</option>)}</select></label>
      <button type="button" onClick={addLevel} disabled={visibleLevels.includes(selectedLevel)}>Adicionar {selectedLevel === 0 ? 'truques' : 'círculo'}</button>
    </div>
    {visibleLevels.length === 0 && <p className="spell-empty">Adicione truques ou um círculo para cadastrar suas magias.</p>}
    <div className="spell-groups">{visibleLevels.map(level => {
      const slot = casting.slots.find(item => item.level === level);
      const legacyNotes = casting.levels.find(entry => entry.level === level)?.spells ?? '';
      const spells = casting.spells.filter(spell => spell.level === level);
      return <section className="spell-group" key={level}>
        <div className="spell-group-title"><h3>{levelLabel(level)}</h3><button type="button" className="spell-remove" onClick={() => removeLevel(level)}>Remover grupo</button></div>
        {level > 0 && slot && <div className="spell-slot-fields">
          <label>Espaços totais<input type="number" min="0" max="99" value={slot.maximum} onChange={event => update(current => ({ slots: current.slots.map(item => item.level === level ? { ...item, maximum: Math.max(0, Math.min(99, Math.trunc(Number(event.target.value)))), expended: Math.min(item.expended, Math.max(0, Math.trunc(Number(event.target.value)))) } : item) }))}/></label>
          <label>Espaços gastos<input type="number" min="0" max="99" value={slot.expended} onChange={event => update(current => ({ slots: current.slots.map(item => item.level === level ? { ...item, expended: Math.max(0, Math.min(item.maximum, Math.trunc(Number(event.target.value)))) } : item) }))}/></label>
          <output>{Math.max(0, slot.maximum - slot.expended)} disponíveis</output>
        </div>}
        {legacyNotes && <label>Registro anterior de magias<textarea value={legacyNotes} onChange={event => update(current => ({ levels: current.levels.map(entry => entry.level === level ? { ...entry, spells: event.target.value } : entry) }))}/></label>}
        <div className="spell-cards">{spells.map(spell => <details className="spell-card" key={spell.id} open>
          <summary>{spell.name || (level === 0 ? 'Novo truque' : 'Nova magia')}</summary>
          <div className="spell-card-body"><datalist id={`spell-schools-${spell.id}`}>{['Abjuração', 'Adivinhação', 'Conjuração', 'Encantamento', 'Evocação', 'Ilusão', 'Necromancia', 'Transmutação'].map(name => <option key={name} value={name}/>)}</datalist>
            <div className="spell-fields">
              <label>Nome<input value={spell.name} maxLength={120} onChange={event => editSpell(spell.id, { name: event.target.value })}/></label>
              <label>Escola de magia<input list={`spell-schools-${spell.id}`} value={spell.school} maxLength={80} placeholder="Selecione ou informe" onChange={event => editSpell(spell.id, { school: event.target.value })}/></label>
              <label>Tempo de conjuração<input value={spell.castingTime} maxLength={200} placeholder="Ex.: 1 ação" onChange={event => editSpell(spell.id, { castingTime: event.target.value })}/></label>
              <label>Alcance<input value={spell.range} maxLength={200} placeholder="Ex.: Toque, 18 m" onChange={event => editSpell(spell.id, { range: event.target.value })}/></label>
              <label>Duração<input value={spell.duration} maxLength={200} placeholder="Ex.: Instantânea" onChange={event => editSpell(spell.id, { duration: event.target.value })}/></label>
            </div>
            <fieldset className="spell-components"><legend>Componentes</legend>{([['verbal', 'Verbal (V)'], ['somatic', 'Somático (S)'], ['material', 'Material (M)']] as const).map(([key, label]) => <label className="sheet-check" key={key}><input type="checkbox" checked={spell.components[key]} onChange={event => editSpell(spell.id, { components: { ...spell.components, [key]: event.target.checked } })}/>{label}</label>)}</fieldset>
            {(spell.components.material || spell.components.materials) && <label>Materiais e custo<input value={spell.components.materials} maxLength={1000} onChange={event => editSpell(spell.id, { components: { ...spell.components, materials: event.target.value } })}/></label>}
            <div className="spell-flags">{([['ritual', 'Ritual'], ['concentration', 'Concentração'], ['prepared', 'Preparada']] as const).filter(([key]) => key !== 'prepared' || (level > 0 && spell.roll?.preparation === 'prepared')).map(([key, label]) => <label className="sheet-check" key={key}><input type="checkbox" checked={spell[key]} onChange={event => editSpell(spell.id, { [key]: event.target.checked })}/>{label}</label>)}</div>
            <SpellRollEditor level={level} sheet={sheet} value={spell.roll} onChange={roll => editSpell(spell.id, { roll })}/>
            <label>Descrição<textarea value={spell.description} maxLength={10000} onChange={event => editSpell(spell.id, { description: event.target.value })}/></label>
            <label>{level === 0 ? 'Evolução do truque' : 'Em círculos superiores'}<textarea value={spell.higherLevels} maxLength={10000} onChange={event => editSpell(spell.id, { higherLevels: event.target.value })}/></label>
            <button type="button" className="spell-remove" onClick={() => removeSpell(spell)}>Remover {level === 0 ? 'truque' : 'magia'}</button>
          </div>
        </details>)}</div>
        <button type="button" className="spell-add" disabled={casting.spells.length >= 200} onClick={() => addSpell(level)}>＋ Adicionar {level === 0 ? 'truque' : 'magia'}</button>
      </section>;
    })}</div>
    <label>Observações de preparação e foco<textarea value={casting.preparationNotes} onChange={event => update({ preparationNotes: event.target.value })}/></label>
  </section>;
}
