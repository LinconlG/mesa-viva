import { useEffect, useState } from 'react';
import type { CombatEffect, CombatVitals, VitalsChange } from '@mesa-viva/protocol';

const boundaries = { manual: 'Remoção manual', round: 'Nesta rodada', start: 'Início do turno deste token', end: 'Fim do turno deste token' };
export function CombatVitalsPanel({ vitals, round, admin, disabled, onCommand }: { vitals: CombatVitals; round: number; admin: boolean; disabled: boolean; onCommand: (change: VitalsChange, version?: string) => Promise<boolean> }) {
  const makeDraft = () => ({ hitPoints: { ...vitals.hitPoints }, conditions: vitals.conditions.join(', '), concentration: vitals.concentration, notes: vitals.notes });
  const [draft, setDraft] = useState(makeDraft);
  const [draftVersion, setDraftVersion] = useState(vitals.version);
  const [dirty, setDirty] = useState(false);
  const [amount, setAmount] = useState(1);
  const [effect, setEffect] = useState({ name: '', source: '', duration: '', boundary: 'manual' as CombatEffect['boundary'], expiresRound: round });
  useEffect(() => { if (!dirty) { setDraft(makeDraft()); setDraftVersion(vitals.version); } }, [vitals.version, dirty]);
  const stale = dirty && draftVersion !== vitals.version;
  return <section className="combat-vitals" aria-label="PV e estado manual">
    <strong>PV {vitals.hitPoints.current} / {vitals.hitPoints.maximum} · temporários {vitals.hitPoints.temporary}</strong>
    {vitals.conditions.length > 0 && <p>Condições: {vitals.conditions.join(', ')}</p>}
    {vitals.concentration && <p>Concentração: {vitals.concentration}</p>}
    {vitals.notes && <p className="combat-vitals-notes">{vitals.notes}</p>}
    {vitals.concentrationCheck && <p className="combat-reminder" role="status">Conferir teste de concentração após dano. O resultado e suas consequências são manuais.</p>}
    {admin && <fieldset disabled={disabled}>
      <div className="combat-hp-apply"><label>Valor de dano / cura<input type="number" min="1" max="99999" step="1" value={amount} onChange={event => setAmount(Math.trunc(Number(event.target.value)) || 0)}/></label><div className="combat-actions"><button type="button" disabled={amount < 1 || amount > 99999} onClick={() => void onCommand({ operation: 'damage', amount })}>Aplicar dano</button><button type="button" disabled={amount < 1 || amount > 99999} onClick={() => void onCommand({ operation: 'heal', amount })}>Aplicar cura</button></div></div>
      <small>Dano consome PV temporários primeiro. Cura não ultrapassa os PV máximos. Resistências, testes contra a morte e consequências não são automáticos.</small>
      <details><summary>Editar PV, condições e concentração</summary><div className="combat-vitals-fields">
        {([['current', 'PV atuais'], ['maximum', 'PV máximos'], ['temporary', 'PV temporários']] as const).map(([key, label]) => <label key={key}>{label}<input type="number" min={key === 'maximum' ? 1 : 0} max="99999" step="1" value={draft.hitPoints[key]} onChange={event => { setDirty(true); setDraft(current => ({ ...current, hitPoints: { ...current.hitPoints, [key]: Math.trunc(Number(event.target.value)) || 0 } })); }}/></label>)}
        <label>Condições (separadas por vírgula)<input value={draft.conditions} maxLength={1200} placeholder="Ex.: Caído, Envenenado" onChange={event => { setDirty(true); setDraft(current => ({ ...current, conditions: event.target.value })); }}/></label>
        <label>Concentração<input value={draft.concentration} maxLength={120} placeholder="Nome da magia; vazio para encerrar" onChange={event => { setDirty(true); setDraft(current => ({ ...current, concentration: event.target.value })); }}/></label>
        <label>Observações<textarea value={draft.notes} maxLength={4000} onChange={event => { setDirty(true); setDraft(current => ({ ...current, notes: event.target.value })); }}/></label>
        {stale && <p className="combat-reminder">O estado mudou enquanto você editava. Recarregue os campos antes de salvar; sua edição não foi sobrescrita.</p>}
        <button type="button" disabled={!dirty || stale} onClick={async () => { if (await onCommand({ operation: 'manual', hitPoints: draft.hitPoints, conditions: draft.conditions.split(',').map(item => item.trim()).filter(Boolean), concentration: draft.concentration, notes: draft.notes }, draftVersion)) setDirty(false); }}>Salvar PV e estado</button>
        <button type="button" disabled={!dirty} onClick={() => { setDraft(makeDraft()); setDraftVersion(vitals.version); setDirty(false); }}>Descartar edição e carregar estado atual</button>
      </div></details>
      {vitals.concentrationCheck && <button type="button" onClick={() => void onCommand({ operation: 'concentration-checked' })}>Marcar concentração como conferida</button>}
      <button type="button" onClick={() => { if (window.confirm('Desfazer o último ajuste de PV/estado? Só será aplicado se não houver mudança posterior.')) void onCommand({ operation: 'undo' }); }}>Desfazer último ajuste de PV/estado</button>
    </fieldset>}
    {vitals.effects.length > 0 && <ul className="combat-effects">{vitals.effects.map(item => <li key={item.id}><strong>{item.name}</strong>{item.source && <span>Origem: {item.source}</span>}{item.duration && <span>Duração: {item.duration}</span>}<small>{boundaries[item.boundary]}{item.expiresRound === null ? '' : ` · rodada ${item.expiresRound}`}</small>{item.due && <p className="combat-reminder">Conferir término; remoção manual.</p>}{admin && <button type="button" disabled={disabled} onClick={() => void onCommand({ operation: 'effect-remove', effectId: item.id })}>Remover efeito</button>}</li>)}</ul>}
    {admin && <fieldset disabled={disabled}><details><summary>Adicionar efeito</summary><div className="combat-vitals-fields">
      <label>Nome<input value={effect.name} maxLength={80} onChange={event => setEffect(current => ({ ...current, name: event.target.value }))}/></label>
      <label>Origem<input value={effect.source} maxLength={160} placeholder="Magia, habilidade, item…" onChange={event => setEffect(current => ({ ...current, source: event.target.value }))}/></label>
      <label>Duração / descrição<input value={effect.duration} maxLength={120} placeholder="Ex.: 1 minuto, até dispensar…" onChange={event => setEffect(current => ({ ...current, duration: event.target.value }))}/></label>
      <label>Lembrete de término<select value={effect.boundary} onChange={event => setEffect(current => ({ ...current, boundary: event.target.value as CombatEffect['boundary'] }))}>{Object.entries(boundaries).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {effect.boundary !== 'manual' && <label>Rodada de término<input type="number" min="1" max="1000000" step="1" value={effect.expiresRound} onChange={event => setEffect(current => ({ ...current, expiresRound: Number(event.target.value) }))}/></label>}
      <button type="button" disabled={!effect.name.trim() || vitals.effects.length >= 30 || (effect.boundary !== 'manual' && (!Number.isInteger(effect.expiresRound) || effect.expiresRound < 1 || effect.expiresRound > 1000000))} onClick={async () => { if (await onCommand({ operation: 'effect-add', ...effect, expiresRound: effect.boundary === 'manual' ? null : effect.expiresRound })) setEffect({ name: '', source: '', duration: '', boundary: 'manual', expiresRound: round }); }}>Adicionar efeito</button>
    </div></details></fieldset>}
    {admin && vitals.lastChange && <small>Último ajuste: {vitals.lastChange}</small>}
  </section>;
}
