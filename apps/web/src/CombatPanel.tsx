import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import type { CombatAction, CombatState, SceneSummary, MovementBudget, MovementMode } from '@mesa-viva/protocol';
import { api, ApiError, errorMessage } from './api';
import './combat.css';
import { CombatVitalsPanel } from './CombatVitalsPanel';

type Command = { commandId: string; revision: number; action: CombatAction };
const modeLabels: Record<MovementMode, string> = { walking: 'Caminhar', flying: 'Voar', swimming: 'Nadar', climbing: 'Escalar', burrowing: 'Escavar' };

function MovementControls({ tokenId, movement, admin, disabled, onCommand }: { tokenId: string; movement: MovementBudget; admin: boolean; disabled: boolean; onCommand: (action: CombatAction) => void }) {
  function adjust(key: 'budget' | 'spent' | 'extra' | 'multiplier', value: number) {
    if (!Number.isFinite(value) || value === movement[key]) return;
    const next = { ...movement, [key]: value };
    if (key === 'extra') next.budget = Math.max(0, movement.budget + value - movement.extra);
    onCommand({ type: 'movement', tokenId, budget: next.budget, spent: next.spent, extra: next.extra, multiplier: next.multiplier });
  }
  return <fieldset className="combat-movement" disabled={disabled}>
    <strong>Movimento: {Number(Math.max(0, movement.budget - movement.spent).toFixed(2))} / {Number(movement.budget.toFixed(2))} m restantes</strong>
    <label>Modo de deslocamento<select value={movement.mode} onChange={event => onCommand({ type: 'mode', tokenId, mode: event.target.value as MovementMode })}>{Object.entries(modeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <small>Mudar o modo não devolve metros gastos. O mestre pode ajustar o orçamento atual.</small>
    {admin && <>{([['budget', 'Orçamento deste turno (m)', 0, 10000], ['spent', 'Gasto — correção (m)', 0, 10000], ['extra', 'Extra por turno (m)', -1000, 1000], ['multiplier', 'Multiplicador de custo (terreno)', 1, 10]] as const).map(([key, label, min, max]) => <label key={key}>{label}<input key={String(movement[key])} type="number" step="0.5" min={min} max={max} defaultValue={movement[key]} onBlur={event => { const value = Number(event.currentTarget.value); if (value >= min && value <= max) adjust(key, value); else event.currentTarget.value = String(movement[key]); }}/></label>)}<button type="button" onClick={() => onCommand({ type: 'undo-move', tokenId })}>Desfazer último movimento deste turno</button></>}
  </fieldset>;
}
export function CombatPanel({ scene, admin = false, compact = false, onState }: { scene: SceneSummary; admin?: boolean; compact?: boolean; onState?: (state: CombatState) => void }) {
  const [state, setState] = useState<CombatState | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [retry, setRetry] = useState(false);
  const [detailTokenId, setDetailTokenId] = useState('');
  const stateListener = useRef(onState);
  stateListener.current = onState;
  useEffect(() => { if (state) stateListener.current?.(state); }, [state]);
  const pending = useRef<Command | null>(null);
  const locked = useRef(false);
  function accept(incoming: CombatState) {
    if (incoming.sceneId === scene.id) setState(current => current && current.revision > incoming.revision ? current : incoming);
  }
  useEffect(() => {
    let current = true;
    const refresh = () => api<{ combat: CombatState }>(`/api/scenes/${scene.id}/combat`).then(result => { if (current) accept(result.combat); }).catch(error => { if (current) setMessage(errorMessage(error)); });
    const socket = io({ transports: ['websocket', 'polling'] });
    socket.on('connect', () => { if (!admin) void refresh(); });
    socket.on('session:ready', role => { if (admin && role.role === 'admin') socket.emit('admin:watch', scene.campaignId, (result: { ok: boolean }) => { if (result.ok) void refresh(); }); });
    socket.on('combat:state', accept);
    return () => { current = false; socket.disconnect(); };
  }, [scene.id, scene.campaignId, admin]);
  async function command(action?: CombatAction) {
    if (!state || locked.current || scene.status !== 'active' || (!admin && action?.type !== 'mode' && pending.current?.action.type !== 'mode')) return;
    if (!pending.current && action) pending.current = { commandId: crypto.randomUUID(), revision: state.revision, action };
    if (!pending.current) return;
    locked.current = true; setBusy(true); setMessage('');
    try {
      const result = await api<{ combat: CombatState }>(`/api/scenes/${scene.id}/combat`, { method: 'POST', body: JSON.stringify(pending.current) });
      accept(result.combat); pending.current = null; setRetry(false); setSelected([]);
      return true;
    } catch (error) {
      setMessage(errorMessage(error));
      if (error instanceof ApiError && error.status < 500 && error.code !== 'invalid_response') {
        pending.current = null; setRetry(false);
        try { const result = await api<{ combat: CombatState }>(`/api/scenes/${scene.id}/combat`); accept(result.combat); } catch { /* Keep the last confirmed state. */ }
      } else setRetry(true);
      return false;
    } finally { locked.current = false; setBusy(false); }
  }
  if (!state) return <p role="status">{message || 'Carregando iniciativa…'}</p>;
  const entries = admin ? state.entries : state.entries.filter(entry => scene.tokens.some(token => token.id === entry.tokenId));
  const current = entries.find(entry => entry.tokenId === state.currentTokenId);
  const currentIndex = state.entries.findIndex(entry => entry.tokenId === state.currentTokenId);
  const available = scene.tokens.filter(token => !state.entries.some(entry => entry.tokenId === token.id));
  return <section className="combat-panel" aria-label="Iniciativa e turnos">
    <header><strong>{state.enabled ? `Rodada ${state.round}${state.paused ? ' · Pausado' : ''}` : 'Encontro em preparação'}</strong><span>{state.enabled ? current ? `Turno: ${current.name}` : 'Aguardando turno visível' : 'Combate desligado'}</span></header>
    {message && <p role="status">{message}</p>}
    {(state.movementPaused || (state.enabled && state.paused)) && <p role="status">Movimentação dos jogadores pausada pelo mestre.</p>}
    {retry && <button type="button" disabled={busy} onClick={() => void command()}>Confirmar comando pendente (sem repetir)</button>}
    {admin && <fieldset disabled={busy || retry || scene.status !== 'active'}>
      {scene.status !== 'active' && <p>Ative esta cena para controlar o encontro.</p>}
      {!state.enabled ? <button type="button" disabled={!state.entries.length} onClick={() => void command({ type: 'start' })}>Iniciar combate</button> : <><div className="combat-actions"><button type="button" disabled={state.paused || (state.round === 1 && currentIndex === 0)} onClick={() => void command({ type: 'previous' })}>Turno anterior</button><button type="button" disabled={state.paused} onClick={() => void command({ type: 'next' })}>Próximo turno</button><button type="button" onClick={() => void command({ type: state.paused ? 'resume' : 'pause' })}>{state.paused ? 'Retomar' : 'Pausar'}</button></div></>}
      <details className="combat-management" open={!state.enabled}><summary>Gerenciar encontro</summary><div className="combat-management-fields">
        <details><summary>Adicionar participantes</summary><div className="combat-token-options">{available.map(token => <label key={token.id}><input type="checkbox" checked={selected.includes(token.id)} onChange={event => setSelected(ids => event.target.checked ? [...ids, token.id] : ids.filter(id => id !== token.id))}/>{token.name}{token.hidden ? ' (oculto)' : ''}</label>)}{!available.length && <p>Todos os tokens da cena já estão no encontro.</p>}</div><button type="button" disabled={!selected.some(id => available.some(token => token.id === id))} onClick={() => void command({ type: 'add', tokenIds: selected.filter(id => available.some(token => token.id === id)) })}>Incluir selecionados</button></details>
        <button type="button" disabled={!state.entries.length} onClick={() => void command({ type: 'sort' })}>Ordenar por iniciativa</button>
        <button type="button" onClick={() => void command({ type: 'movement-pause', paused: !state.movementPaused })}>{state.movementPaused ? 'Liberar movimento dos jogadores' : 'Pausar movimento dos jogadores'}</button>
        <label>Corrigir rodada<input key={'round-' + state.round} type="number" min="1" max="1000000" defaultValue={state.round} onBlur={event => { const value = Number(event.currentTarget.value); if (value !== state.round && Number.isInteger(value) && value > 0 && value <= 1000000) void command({ type: 'round', value }); else event.currentTarget.value = String(state.round); }}/></label>
        {state.enabled && <button type="button" onClick={() => { if (window.confirm('Encerrar combate? A lista de participantes será mantida.')) void command({ type: 'end' }); }}>Encerrar combate</button>}
        <p className="combat-help">Use o Cursor para arrastar tokens no mapa. O seletor da lateral alterna movimento contabilizado e reposicionamento livre. Voltar turno não restaura movimento.</p>
      </div></details>
    </fieldset>}
    {compact && admin && <><ol className="combat-window-roster" aria-label="Participantes do encontro">{entries.map(entry => <li key={entry.tokenId}><button type="button" className={(entry.tokenId === state.currentTokenId ? 'current ' : '') + (entry.tokenId === detailTokenId ? 'selected' : '')} aria-pressed={entry.tokenId === detailTokenId} onClick={() => setDetailTokenId(current => current === entry.tokenId ? '' : entry.tokenId)}><strong>{entry.name}{entry.tokenId === state.currentTokenId ? ' · turno atual' : ''}</strong><span title="Iniciativa">Ini. {entry.initiative}</span><span title="Pontos de vida">{entry.vitals ? 'PV ' + entry.vitals.hitPoints.current + '/' + entry.vitals.hitPoints.maximum : '—'}</span></button></li>)}</ol>{entries.length > 0 && !entries.some(entry => entry.tokenId === detailTokenId) && <p className="combat-help">Clique em um integrante para ver seus controles.</p>}</>}
    <ol className="combat-order">{entries.map((entry, index) => (!compact || !admin || entry.tokenId === detailTokenId) && <li key={entry.tokenId} className={(entry.tokenId === state.currentTokenId ? 'current ' : '') + (!admin && !entry.vitals && (!entry.movement || !state.enabled) ? 'combat-entry-compact' : '')} aria-current={entry.tokenId === state.currentTokenId ? 'step' : undefined}>{!admin && !entry.vitals && (!entry.movement || !state.enabled) ? <div className="combat-entry-heading"><strong>{entry.name}</strong><b>{entry.initiative}</b></div> : <details className="combat-entry-details" open={compact || !admin ? true : undefined}><summary className="combat-entry-heading"><strong>{entry.name}</strong><b>{entry.initiative}</b></summary>{admin && <fieldset disabled={busy || retry || scene.status !== 'active'}><label>Iniciativa<input key={`${entry.tokenId}-${entry.initiative}`} type="number" min="-1000" max="1000" defaultValue={entry.initiative} onBlur={event => { const value = Number(event.currentTarget.value); if (Number.isFinite(value) && Math.abs(value) <= 1000 && value !== entry.initiative) void command({ type: 'initiative', tokenId: entry.tokenId, value }); else event.currentTarget.value = String(entry.initiative); }}/></label><button type="button" onClick={() => void command({ type: 'roll', tokenId: entry.tokenId })}>Rolar d20 + iniciativa da ficha</button>{entry.lastRoll && <small>{entry.lastRoll}</small>}<div className="combat-actions"><button type="button" disabled={!index} aria-label={`Subir ${entry.name}`} onClick={() => void command({ type: 'reorder', tokenId: entry.tokenId, direction: -1 })}>↑</button><button type="button" disabled={index === state.entries.length - 1} aria-label={`Descer ${entry.name}`} onClick={() => void command({ type: 'reorder', tokenId: entry.tokenId, direction: 1 })}>↓</button>{state.enabled && <button type="button" onClick={() => void command({ type: 'select', tokenId: entry.tokenId })}>Definir turno</button>}</div><button type="button" onClick={() => void command({ type: 'remove', tokenId: entry.tokenId })}>Retirar do encontro</button></fieldset>}{entry.vitals && <CombatVitalsPanel vitals={entry.vitals} round={state.round} admin={admin} disabled={busy || retry || scene.status !== 'active'} onCommand={async (change, version) => Boolean(await command({ type: 'vitals', tokenId: entry.tokenId, version: version ?? entry.vitals!.version, change }))}/>}{entry.movement && state.enabled && <MovementControls tokenId={entry.tokenId} movement={entry.movement} admin={admin} disabled={busy || retry || scene.status !== 'active'} onCommand={action => void command(action)}/>}</details>}</li>)}</ol>
    {!entries.length && <p>{admin ? 'Adicione tokens da cena para preparar a iniciativa.' : 'Nenhum participante visível no encontro.'}</p>}
    {!admin && <p className="combat-help">A lista mostra apenas tokens visíveis para você. O mestre controla a ordem e os turnos.</p>}
  </section>;
}
