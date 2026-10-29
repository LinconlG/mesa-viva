import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { CharacterSummary, DiceRoll, ParticipantSummary, SheetRollSource } from '@mesa-viva/protocol';
import { ApiError, api, errorMessage } from './api';
import { SheetRollPicker } from './SheetRollPicker';
import type { SheetSelection } from './SheetRollPicker';
import './dice.css';
import { DiceResult } from './DiceResult';

const visibilityLabels = { public: 'Pública', gm: 'Somente mestre', private: 'Jogador + mestre' };
const modeLabels = { normal: 'Normal', advantage: 'Vantagem', disadvantage: 'Desvantagem' };
const diceSides = [4, 6, 8, 10, 12, 20, 100];
type RollRequest = { commandId: string; expression?: string; source?: SheetRollSource; visibility: DiceRoll['visibility']; mode: DiceRoll['mode']; recipientId?: string };

export function DicePanel({ campaignId, admin = false, participants = [], characters = [] }: { campaignId: string; admin?: boolean; participants?: ParticipantSummary[]; characters?: CharacterSummary[] }) {
  const [expression, setExpression] = useState('1d20');
  const [inputMode, setInputMode] = useState<'builder' | 'formula' | 'sheet'>(characters.length ? 'sheet' : 'builder');
  const [sheetSelection, setSheetSelection] = useState<SheetSelection>(null);
  const [sheetRevision, setSheetRevision] = useState(0);
  const [quantities, setQuantities] = useState<Record<number, number>>({ 20: 1 });
  const [modifier, setModifier] = useState(0);
  const [visibility, setVisibility] = useState<DiceRoll['visibility']>('public');
  const [recipientId, setRecipientId] = useState('');
  const [mode, setMode] = useState<DiceRoll['mode']>('normal');
  const [rolls, setRolls] = useState<DiceRoll[]>([]);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef<RollRequest | null>(null);
  const locked = useRef(false);
  const diceCount = diceSides.reduce((sum, sides) => sum + (quantities[sides] ?? 0), 0);
  const builtExpression = diceSides.filter(sides => quantities[sides]).map(sides => `${quantities[sides]}d${sides}`).join('+') + (modifier ? `${modifier > 0 ? '+' : ''}${modifier}` : '');
  const sheetMode = inputMode === 'sheet';
  const rollExpression = sheetMode ? sheetSelection?.expression ?? '' : inputMode === 'builder' ? builtExpression : expression;
  const effectRoll = sheetMode && sheetSelection?.source.phase === 'effect';
  const effectiveMode = effectRoll ? 'normal' : mode;
  const invalidSelection = sheetMode ? !sheetSelection : inputMode === 'builder' && (!diceCount || (mode !== 'normal' && quantities[20] !== 1));
  const needsRecipient = admin && visibility === 'private';
  const invalidRecipient = needsRecipient && !participants.some(participant => participant.id === recipientId);
  function changeQuantity(sides: number, quantity: number) {
    const next = Math.max(0, Math.min(100 - diceCount + (quantities[sides] ?? 0), Math.trunc(quantity) || 0));
    setQuantities(current => ({ ...current, [sides]: next }));
  }
  function merge(incoming: DiceRoll[]) {
    setRolls(current => [...new Map([...current, ...incoming].map(roll => [roll.id, roll])).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100));
  }
  useEffect(() => {
    let current = true;
    const socket = io({ transports: ['websocket', 'polling'] });
    const refresh = () => {
      api<{ rolls: DiceRoll[] }>(`/api/campaigns/${campaignId}/dice`).then(result => { if (current) { merge(result.rolls); setMessage(''); } }).catch(error => { if (current) setMessage(errorMessage(error)); });
    };
    socket.on('connect', () => { if (!admin) refresh(); });
    socket.on('session:ready', role => { if (admin && role.role === 'admin') socket.emit('admin:watch', campaignId, (result: { ok: boolean }) => { if (result.ok) refresh(); }); });
    socket.on('dice:roll', roll => { if (roll.campaignId === campaignId) merge([roll]); });
    const refreshSheet = () => setSheetRevision(value => value + 1);
    socket.on('connect', refreshSheet);
    socket.on('character:sheet', (payload: { campaignId: string }) => { if (payload.campaignId === campaignId) refreshSheet(); });
    window.addEventListener('mesa-viva:sheet-saved', refreshSheet);
    return () => { current = false; socket.disconnect(); window.removeEventListener('mesa-viva:sheet-saved', refreshSheet); };
  }, [campaignId, admin]);
  async function roll() {
    if (locked.current || (!retry && (invalidSelection || invalidRecipient || !rollExpression.trim()))) return;
    locked.current = true; setBusy(true); setMessage('');
    pending.current ??= { commandId: crypto.randomUUID(), ...(sheetMode && sheetSelection ? { source: sheetSelection.source } : { expression: rollExpression }), visibility, mode: effectiveMode, ...(needsRecipient ? { recipientId } : {}) };
    try {
      const result = await api<{ roll: DiceRoll | null }>(`/api/campaigns/${campaignId}/dice`, { method: 'POST', body: JSON.stringify(pending.current) });
      if (result.roll) merge([result.roll]);
      else setMessage('Rolagem enviada somente ao mestre.');
      pending.current = null; setRetry(false);
    } catch (error) {
      setMessage(errorMessage(error));
      if (error instanceof ApiError && error.status < 500 && error.code !== 'invalid_response') { pending.current = null; setRetry(false); }
      else setRetry(true);
    }
    finally { locked.current = false; setBusy(false); }
  }
  return <section className="dice-panel" aria-label="Rolagens de dados">
    <form onSubmit={event => { event.preventDefault(); void roll(); }}>
      <fieldset disabled={busy || retry}>
        <label>Selecionar dados<select value={inputMode} onChange={event => { const next = event.target.value as typeof inputMode; if (next === 'formula') setExpression(rollExpression || builtExpression); setInputMode(next); }}><option value="builder">Montar rolagem</option><option value="formula">Digitar fórmula</option>{characters.length > 0 && <option value="sheet">Ataques e magias da ficha</option>}</select></label>
        {sheetMode && <SheetRollPicker characters={characters} revision={sheetRevision} onChange={setSheetSelection}/>}
        {inputMode === 'builder' && <>
          <div className="dice-quantities">{diceSides.map(sides => <div className="dice-quantity" key={sides}>
            <strong>d{sides}</strong>
            <button type="button" aria-label={`Remover um d${sides}`} disabled={!quantities[sides]} onClick={() => changeQuantity(sides, (quantities[sides] ?? 0) - 1)}>−</button>
            <input aria-label={`Quantidade de d${sides}`} type="number" min="0" max={100 - diceCount + (quantities[sides] ?? 0)} step="1" value={quantities[sides] ?? 0} onChange={event => changeQuantity(sides, Number(event.target.value))}/>
            <button type="button" aria-label={`Adicionar um d${sides}`} disabled={diceCount >= 100} onClick={() => changeQuantity(sides, (quantities[sides] ?? 0) + 1)}>+</button>
          </div>)}</div>
          <label>Bônus / penalidade<input type="number" min="-10000" max="10000" step="1" value={modifier} onChange={event => setModifier(Math.max(-10000, Math.min(10000, Math.trunc(Number(event.target.value)) || 0)))}/></label>
          <button type="button" onClick={() => { setQuantities({}); setModifier(0); setMode('normal'); }}>Limpar dados</button>
        </>}
        <label>{inputMode === 'builder' ? `Rolagem combinada · ${diceCount} dado(s)` : sheetMode ? sheetSelection?.source.phase === 'combined' ? 'Acerto · fórmula automática' : 'Fórmula automática da ficha salva' : 'Fórmula'}<input value={rollExpression} readOnly={inputMode !== 'formula'} maxLength={150} onChange={event => setExpression(event.target.value)} placeholder="2d6+1d8+3" autoComplete="off"/></label>
        {sheetMode && sheetSelection?.effectExpression && <label>Dano · fórmula automática<input value={sheetSelection.effectExpression} readOnly/><small>No crítico, os dados desta fórmula dobram automaticamente.</small></label>}
        <label>Modo<select value={effectiveMode} disabled={effectRoll} onChange={event => setMode(event.target.value as DiceRoll['mode'])}>{Object.entries(modeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Quem recebe<select value={visibility} onChange={event => setVisibility(event.target.value as DiceRoll['visibility'])}>{Object.entries(visibilityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {needsRecipient && <label>Jogador destinatário<select value={participants.some(participant => participant.id === recipientId) ? recipientId : ''} onChange={event => setRecipientId(event.target.value)}><option value="">Selecione um jogador</option>{participants.map(participant => <option key={participant.id} value={participant.id}>{participant.displayName}</option>)}</select></label>}
        {!admin && visibility === 'private' && <p className="dice-help">Somente você e o mestre recebem esta rolagem.</p>}
      </fieldset>
      <p className="dice-help">Até 100 dados, com + e −. {sheetMode ? 'Vantagem/desvantagem somente no acerto. Os bônus são recalculados no servidor com a ficha salva.' : 'Vantagem/desvantagem exige um único d20 na fórmula, por exemplo 1d20+5.'}</p>
      {invalidSelection && !sheetMode && <p className="dice-help">{!diceCount ? 'Selecione pelo menos um dado.' : 'Para vantagem/desvantagem, selecione exatamente um d20 ou use o modo Normal.'}</p>}
      {invalidRecipient && !retry && <p className="dice-help">{participants.length ? 'Escolha o jogador que receberá o resultado com você.' : 'Não há jogadores com acesso nesta campanha.'}</p>}
      <button type="submit" className="scene-upload-button" disabled={busy || (!retry && (!rollExpression.trim() || invalidSelection || invalidRecipient))}>{busy ? 'Rolando…' : retry ? 'Tentar novamente (mesma rolagem)' : sheetMode ? effectRoll ? (rollExpression === '0' ? 'Conjurar / publicar efeito' : 'Rolar dano / cura') : sheetSelection?.source.phase === 'combined' ? 'Rolar acerto + dano' : 'Rolar acerto' : 'Rolar todos os dados'}</button>
      {retry && <><p className="dice-help">Se a conexão caiu, repetir confirma o mesmo resultado, sem rolar de novo.</p><button type="button" disabled={busy} onClick={() => { pending.current = null; setRetry(false); setMessage(''); }}>Voltar à edição</button></>}
      {message && <p role="status">{message}</p>}
    </form>
    <section className="dice-history-panel" aria-label="Histórico de rolagens">
    <h3>Histórico da campanha</h3>
    <p className="dice-help">Últimas 100 rolagens permitidas para você. {admin ? 'Você recebe todos os modos.' : 'Resultados exclusivos do mestre não aparecem aqui.'}</p>
    <ol className="dice-history">{rolls.map(item => <li key={item.id}><div><strong>{item.authorName}</strong><small>{visibilityLabels[item.visibility]}{item.visibility === 'private' && item.recipientName ? ` (${item.recipientName})` : ''} · {modeLabels[item.mode]}</small></div>{item.label && <p className="dice-action-label">{item.label}</p>}<DiceResult roll={item}/><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('pt-BR')}</time></li>)}</ol>
    {!rolls.length && <p className="dice-help">Nenhuma rolagem disponível.</p>}
    </section>
  </section>;
}
