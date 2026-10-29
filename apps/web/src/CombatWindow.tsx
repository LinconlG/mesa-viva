import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import type { CombatState, SceneSummary } from '@mesa-viva/protocol';
import { CombatPanel } from './CombatPanel';
import './combat-window.css';

type Box = { x: number; y: number; width: number; height: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
function fit(box: Box): Box {
  const width = clamp(box.width, Math.min(360, window.innerWidth - 16), window.innerWidth - 16);
  const height = clamp(box.height, Math.min(250, window.innerHeight - 16), window.innerHeight - 16);
  return { width, height, x: clamp(box.x, 8, window.innerWidth - width - 8), y: clamp(box.y, 8, window.innerHeight - height - 8) };
}
function initialBox(key: string): Box {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Box | null;
    if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return fit(saved);
  } catch { /* Storage is optional; window controls work without it. */ }
  return fit({ x: 96, y: 82, width: 550, height: 640 });
}

export function CombatWindow({ scene, openRequest, blocked }: { scene: SceneSummary; openRequest: number; blocked: boolean }) {
  const storageKey = `mesa-viva-combat-window-${scene.id}`;
  const [box, setBox] = useState(() => initialBox(storageKey));
  const boxRef = useRef(box);
  const [open, setOpen] = useState(false);
  const [everOpened, setEverOpened] = useState(false);
  const [combat, setCombat] = useState<CombatState | null>(null);
  const wasEnabled = useRef(false);
  const lastRequest = useRef(openRequest);
  const titleId = useId();
  const moveHandle = useRef<HTMLButtonElement>(null);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const gesture = useRef<{ pointerId: number; mode: 'move' | 'resize'; x: number; y: number; box: Box } | null>(null);
  function updateBox(next: Box) { boxRef.current = next; setBox(next); }
  function saveBox() { try { localStorage.setItem(storageKey, JSON.stringify(boxRef.current)); } catch { /* Optional preference. */ } }
  function show() { setOpen(true); setEverOpened(true); }
  function receiveState(state: CombatState) { setCombat(state); }
  useEffect(() => {
    if (lastRequest.current !== openRequest) { lastRequest.current = openRequest; show(); }
  }, [openRequest]);
  useEffect(() => {
    const enabled = Boolean(combat?.enabled && scene.status === 'active');
    if (enabled && !wasEnabled.current) show();
    wasEnabled.current = enabled;
  }, [combat?.enabled, scene.status]);
  useEffect(() => {
    const resize = () => updateBox(fit(boxRef.current));
    window.addEventListener('resize', resize);
    document.addEventListener('fullscreenchange', resize);
    return () => { window.removeEventListener('resize', resize); document.removeEventListener('fullscreenchange', resize); };
  }, []);
  useEffect(() => {
    if (open && !blocked) moveHandle.current?.focus({ preventScroll: true });
  }, [open, blocked]);
  function start(event: PointerEvent<HTMLButtonElement>, mode: 'move' | 'resize') {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { pointerId: event.pointerId, mode, x: event.clientX, y: event.clientY, box: { ...boxRef.current } };
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - current.x; const dy = event.clientY - current.y;
    if (current.mode === 'move') updateBox(fit({ ...current.box, x: current.box.x + dx, y: current.box.y + dy }));
    else updateBox({ ...current.box, width: clamp(current.box.width + dx, Math.min(360, window.innerWidth - 16), window.innerWidth - current.box.x - 8), height: clamp(current.box.height + dy, Math.min(250, window.innerHeight - 16), window.innerHeight - current.box.y - 8) });
  }
  function finish(event: PointerEvent<HTMLButtonElement>, cancel = false) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    if (cancel) updateBox(fit(gesture.current.box));
    gesture.current = null; saveBox();
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, mode: 'move' | 'resize') {
    const direction = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key];
    if (!direction) return;
    event.preventDefault(); event.stopPropagation();
    const dx = direction[0]! * (event.shiftKey ? 40 : 10); const dy = direction[1]! * (event.shiftKey ? 40 : 10);
    const current = boxRef.current;
    updateBox(fit(mode === 'move' ? { ...current, x: current.x + dx, y: current.y + dy } : { ...current, width: current.width + dx, height: current.height + dy }));
    saveBox();
  }
  const style: CSSProperties = { left: box.x, top: box.y, width: box.width, height: box.height };
  return <>
    <section className="combat-window" hidden={!open || blocked} style={style} role="dialog" aria-modal="false" aria-labelledby={titleId} onKeyDown={event => {
      if (event.key === 'Escape' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)) { event.preventDefault(); event.stopPropagation(); setOpen(false); requestAnimationFrame(() => restoreButton.current?.focus()); }
    }}>
      <header className="combat-window-titlebar">
        <button type="button" className="combat-window-drag" ref={moveHandle} title="Arraste para mover. Também aceita teclas de seta." aria-label="Mover janela de combate" onPointerDown={event => start(event, 'move')} onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onKeyDown={event => keyboard(event, 'move')}><span id={titleId}>⚔ Combate</span><small>{scene.name}</small></button>
        <button type="button" className="combat-window-minimize" title="Minimizar sem encerrar o encontro" aria-label="Minimizar janela de combate" onClick={() => { setOpen(false); requestAnimationFrame(() => restoreButton.current?.focus()); }}>—</button>
      </header>
      <div className="combat-window-content"><CombatPanel scene={scene} admin compact onState={receiveState}/></div>
      <footer className="combat-window-footer"><span>Arraste o título para mover · canto para redimensionar</span><button type="button" className="combat-window-resize" aria-label="Redimensionar janela de combate" title="Arraste ou use as setas para redimensionar" onPointerDown={event => start(event, 'resize')} onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onKeyDown={event => keyboard(event, 'resize')}>◢</button></footer>
    </section>
    {!open && everOpened && !blocked && <button ref={restoreButton} type="button" className="combat-window-restore" onClick={show}>⚔ {combat?.enabled ? `Combate · rodada ${combat.round}` : 'Preparar combate'} · Reabrir</button>}
  </>;
}
