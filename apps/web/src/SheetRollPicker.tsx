import { useEffect, useMemo, useState } from 'react';
import type { CharacterSheet, CharacterSummary, DamageDice, SheetRollSource } from '@mesa-viva/protocol';
import { castingMetrics, combatAbilities, damageDiceSides, sheetRollFormula } from '@mesa-viva/domain';
import { api, errorMessage } from './api';

export type SheetSelection = { source: SheetRollSource; expression: string; label: string; effectExpression?: string } | null;
const integer = (value: string, min: number, max: number) => Math.max(min, Math.min(max, Math.trunc(Number(value)) || 0));

export function SheetRollPicker({ characters, revision, onChange }: { characters: CharacterSummary[]; revision: number; onChange: (selection: SheetSelection) => void }) {
  const [selectedCharacter, setSelectedCharacter] = useState('');
  const characterId = characters.find(item => item.id === selectedCharacter)?.id ?? characters[0]?.id ?? '';
  const [loaded, setLoaded] = useState<{ id: string; sheet: CharacterSheet; revision: number } | null>(null);
  const [message, setMessage] = useState('');
  const [itemKey, setItemKey] = useState('');
  const [phase, setPhase] = useState<SheetRollSource['phase']>('combined');
  const [temporaryBonus, setTemporaryBonus] = useState(0);
  const [bonusDice, setBonusDice] = useState<SheetRollSource['bonusDice']>({ count: 0, die: 4 });
  const [effectBonus, setEffectBonus] = useState(0);
  const [effectBonusDice, setEffectBonusDice] = useState<SheetRollSource['bonusDice']>({ count: 0, die: 4 });
  const [spendSlot, setSpendSlot] = useState(true);
  const [castLevel, setCastLevel] = useState(0);
  const [critical, setCritical] = useState(false);
  const sheet = loaded?.id === characterId && loaded.revision === revision ? loaded.sheet : null;
  useEffect(() => {
    let current = true;
    setMessage('');
    if (characterId) api<{ sheet: CharacterSheet }>(`/api/characters/${characterId}/sheet`).then(result => {
      if (current) setLoaded({ id: characterId, sheet: result.sheet, revision });
    }).catch(error => { if (current) setMessage(errorMessage(error)); });
    return () => { current = false; };
  }, [characterId, revision]);
  const options = useMemo(() => sheet ? [
    ...(sheet.combatAttacks ?? []).map(item => ({ key: `attack:${item.id}`, id: item.id, type: 'attack' as const, name: item.name || 'Ataque sem nome', available: item.available, canAttack: true, damage: item.damage, detail: item.range, spell: null })),
    ...sheet.spellcasting.spells.filter(item => item.roll && item.roll.kind !== 'none').map(item => ({ key: `spell:${item.id}`, id: item.id, type: 'spell' as const, name: `${item.name || 'Magia sem nome'} (${item.level ? `${item.level}º círculo` : 'truque'})`, available: item.roll!.available && !(item.level > 0 && item.roll?.preparation === 'prepared' && !item.prepared), canAttack: item.roll!.kind === 'attack', damage: item.roll!.damage, detail: item.range, spell: item })),
  ] : [], [sheet]);
  const selected = options.find(item => item.key === itemKey) ?? options.find(item => item.available) ?? options[0];
  const effectivePhase = selected?.canAttack ? (!selected.damage.length ? 'attack' : phase) : 'effect';
  const selection = useMemo<SheetSelection>(() => {
    if (!sheet || !selected?.available) return null;
    const source: SheetRollSource = { ...(selected.spell ? { castLevel: selected.spell.level === 0 ? 0 : Math.max(selected.spell.level, castLevel), spendSlot: spendSlot && selected.spell.level > 0 && !(selected.canAttack && effectivePhase === 'effect') } : {}), characterId, type: selected.type, itemId: selected.id, phase: effectivePhase, temporaryBonus: effectivePhase === 'effect' ? effectBonus : temporaryBonus, bonusDice: effectivePhase === 'effect' ? effectBonusDice : bonusDice, critical: critical && selected.canAttack && effectivePhase === 'effect', ...(effectivePhase === 'combined' ? { effectBonus, effectBonusDice } : {}) };
    if (source.spendSlot && !sheet.spellcasting.slots.some(slot => slot.level === source.castLevel && slot.expended < slot.maximum)) return null;
    try { return { source, ...sheetRollFormula(sheet, source) }; } catch { return null; }
  }, [sheet, selected, characterId, effectivePhase, temporaryBonus, bonusDice, critical, effectBonus, effectBonusDice, castLevel, spendSlot]);
  useEffect(() => { onChange(selection); }, [selection, onChange]);
  return <section className="sheet-roll-picker">
    <label>Personagem<select value={characterId} onChange={event => { setSelectedCharacter(event.target.value); setItemKey(''); setPhase('combined'); setCritical(false); setTemporaryBonus(0); setBonusDice({ count: 0, die: 4 }); setEffectBonus(0); setEffectBonusDice({ count: 0, die: 4 }); }}>{characters.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {message ? <p role="status">{message}</p> : !sheet ? <p>Carregando a ficha salva…</p> : <>
      <label>Ataque ou magia<select value={selected?.key ?? ''} onChange={event => { setItemKey(event.target.value); setCastLevel(0); setPhase('combined'); setCritical(false); }}><option value="" disabled>Selecione uma ação</option>{options.map(item => <option key={item.key} value={item.key} disabled={!item.available}>{item.type === 'attack' ? 'Arma/ataque' : 'Magia'} · {item.name}{!item.available ? ' · indisponível' : ''}</option>)}</select></label>
      {!options.length && <p>Cadastre e salve um ataque na aba Combate ou uma rolagem na Ficha de magias.</p>}
      {selected && <>
        {selected.spell && selected.spell.level > 0 && <label>Círculo utilizado<select value={Math.max(selected.spell.level, castLevel)} onChange={e => setCastLevel(Number(e.target.value))}>{Array.from({ length: 10 - selected.spell.level }, (_, i) => selected.spell!.level + i).map(level => <option key={level} value={level}>{level}º círculo · {Math.max(0, (sheet.spellcasting.slots.find(s => s.level === level)?.maximum ?? 0) - (sheet.spellcasting.slots.find(s => s.level === level)?.expended ?? 0))} espaços disponíveis</option>)}</select></label>}
        {selected.spell && selected.spell.level > 0 && !(selected.canAttack && effectivePhase === 'effect') && <label className="sheet-check"><input type="checkbox" checked={spendSlot} onChange={e => setSpendSlot(e.target.checked)}/>Consumir 1 espaço (desmarque para ritual, uso gratuito ou simulação)</label>}
        {selected.detail && <p className="dice-help">Alcance: {selected.detail}</p>}
        {selected.canAttack && <><label>Rolagem<select value={effectivePhase} onChange={event => { setPhase(event.target.value as SheetRollSource['phase']); setCritical(false); }}><option value="combined" disabled={!selected.damage.length}>Acerto + dano · automático</option><option value="attack">Somente acerto</option><option value="effect" disabled={!selected.damage.length}>Somente dano · um ataque já realizado</option></select></label>{!selected.damage.length && <p className="dice-help">Cadastre os dados de dano na ficha para rolar o ataque completo.</p>}</>}
        {selected.spell?.roll?.kind === 'save' && <p className="dice-help">CD {castingMetrics(sheet, selected.spell?.roll).saveDC} de {combatAbilities.find(([key]) => key === selected.spell?.roll?.saveAbility)?.[1]}. O alvo faz a resistência; aqui você publica a CD e rola o dano, se houver. O resultado da resistência é aplicado pela mesa.</p>}
        <TemporaryBonuses label={effectivePhase === 'effect' ? 'Dano / cura' : 'Acerto'} bonus={effectivePhase === 'effect' ? effectBonus : temporaryBonus} dice={effectivePhase === 'effect' ? effectBonusDice : bonusDice} onBonus={effectivePhase === 'effect' ? setEffectBonus : setTemporaryBonus} onDice={effectivePhase === 'effect' ? setEffectBonusDice : setBonusDice}/>
        {effectivePhase === 'combined' && <><TemporaryBonuses label="Dano" bonus={effectBonus} dice={effectBonusDice} onBonus={setEffectBonus} onDice={setEffectBonusDice}/><p className="dice-help">Crítico automático pelo d20 mantido. Dados de dano dobram no crítico; bônus fixos não. O dano fica preparado para quando o ataque acertar a CA.</p></>}
        {selected.canAttack && effectivePhase === 'effect' && <label className="sheet-check"><input type="checkbox" checked={critical} onChange={event => setCritical(event.target.checked)}/>Crítico: dobrar dados, sem dobrar bônus fixos</label>}
        {selection ? <output>{selection.label}</output> : <p className="dice-help">Confira atributo de conjuração, preparação, dados e espaços disponíveis.</p>}
      </>}
    </>}
    <p className="dice-help">Usa os valores salvos na ficha. Bônus temporários ficam até você limpar. Espaços são consumidos quando a opção está marcada. Somente dano de um ataque já realizado não consome outro espaço. Munição e PV continuam manuais.</p>
    <button type="button" onClick={() => { setTemporaryBonus(0); setBonusDice({ count: 0, die: 4 }); setEffectBonus(0); setEffectBonusDice({ count: 0, die: 4 }); setCritical(false); }}>Limpar bônus temporários e crítico manual</button>
  </section>;
}

function TemporaryBonuses({ label, bonus, dice, onBonus, onDice }: { label: string; bonus: number; dice: SheetRollSource['bonusDice']; onBonus: (bonus: number) => void; onDice: (dice: SheetRollSource['bonusDice']) => void }) {
  return <details className="dice-temporary-bonuses"><summary>{label} · bônus temporários{bonus || dice.count ? ` (${bonus >= 0 ? '+' : ''}${bonus}${dice.count ? ` + ${dice.count}d${dice.die}` : ''})` : ''}</summary><div>
    <label>Bônus fixo de {label.toLowerCase()}<input type="number" min="-10000" max="10000" step="1" value={bonus} onChange={event => onBonus(integer(event.target.value, -10000, 10000))}/></label>
    <div className="sheet-action-fields"><label>Dados extras de {label.toLowerCase()}<input type="number" min="0" max="50" step="1" value={dice.count} onChange={event => onDice({ ...dice, count: integer(event.target.value, 0, 50) })}/></label><label>Dado<select value={dice.die} onChange={event => onDice({ ...dice, die: Number(event.target.value) as DamageDice['die'] })}>{damageDiceSides.map(die => <option key={die} value={die}>d{die}</option>)}</select></label></div>
  </div></details>;
}
