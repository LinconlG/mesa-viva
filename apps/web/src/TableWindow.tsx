import { useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import './table-window.css';
type Box = { x: number; y: number; width: number; height: number };
let nextZ = 80;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
function fit(box: Box): Box {
  const width = clamp(box.width, Math.min(320, window.innerWidth - 16), window.innerWidth - 16);
  const height = clamp(box.height, Math.min(230, window.innerHeight - 16), window.innerHeight - 16);
  return { width, height, x: clamp(box.x, 8, window.innerWidth - width - 8), y: clamp(box.y, 8, window.innerHeight - height - 8) };
}
export function TableWindow({ title, storageKey, open, onMinimize, onRestore, children, width = 850, height = 680 }: { title: string; storageKey: string; open: boolean; onMinimize: () => void; onRestore: () => void; children: ReactNode; width?: number; height?: number }) {
  const [box, setBox] = useState<Box>(() => {
    try { const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Box | null; if (saved && [saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return fit(saved); } catch { /* optional layout */ }
    return fit({ x: 28, y: 86, width, height });
  });
  const current = useRef(box); current.current = box;
  const [zIndex, setZIndex] = useState(80);
  const titleId = useId();
  const gesture = useRef<{ id: number; x: number; y: number; box: Box; resize: boolean } | null>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef<HTMLButtonElement>(null);
  function update(next: Box, save = false) {
    const value = fit(next); current.current = value; setBox(value);
    if (save) try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* optional layout */ }
  }
  useEffect(() => {
    const resize = () => update(current.current, true);
    window.addEventListener('resize', resize); document.addEventListener('fullscreenchange', resize);
    return () => { window.removeEventListener('resize', resize); document.removeEventListener('fullscreenchange', resize); };
  }, [storageKey]);
  useEffect(() => { if (open) { setZIndex(++nextZ); titleRef.current?.focus({ preventScroll: true }); } }, [open]);
  function minimize() { onMinimize(); requestAnimationFrame(() => restoreRef.current?.focus({ preventScroll: true })); }
  function start(event: PointerEvent<HTMLButtonElement>, resize: boolean) {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, box: { ...current.current }, resize };
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const state = gesture.current; if (!state || state.id !== event.pointerId) return;
    const dx = event.clientX - state.x; const dy = event.clientY - state.y;
    update(state.resize ? { ...state.box, width: state.box.width + dx, height: state.box.height + dy } : { ...state.box, x: state.box.x + dx, y: state.box.y + dy });
  }
  function finish(event: PointerEvent<HTMLButtonElement>, cancel = false) {
    const state = gesture.current; if (!state || state.id !== event.pointerId) return;
    gesture.current = null; update(cancel ? state.box : current.current, true);
  }
  function keyboard(event: KeyboardEvent<HTMLButtonElement>, resize: boolean) {
    const vector = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[event.key];
    if (!vector) return;
    event.preventDefault(); event.stopPropagation();
    const dx = vector[0]! * (event.shiftKey ? 40 : 10); const dy = vector[1]! * (event.shiftKey ? 40 : 10);
    update(resize ? { ...current.current, width: current.current.width + dx, height: current.current.height + dy } : { ...current.current, x: current.current.x + dx, y: current.current.y + dy }, true);
  }
  const style: CSSProperties = { left: box.x, top: box.y, width: box.width, height: box.height, zIndex };
  return <>
    <section hidden={!open} className="table-window" role="dialog" aria-modal="false" aria-labelledby={titleId} style={style} onPointerDownCapture={() => setZIndex(++nextZ)} onFocusCapture={() => setZIndex(++nextZ)} onKeyDown={event => { if (event.key === 'Escape' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)) { event.preventDefault(); event.stopPropagation(); minimize(); } }}>
      <header className="table-window-title"><button ref={titleRef} type="button" className="table-window-drag" aria-label={`Mover ${title}`} title="Arraste ou use as setas" onPointerDown={event => start(event, false)} onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onKeyDown={event => keyboard(event, false)}><span id={titleId}>{title}</span></button><button type="button" onClick={minimize} aria-label={`Minimizar ${title}`}>—</button></header>
      <div className="table-window-body">{children}</div>
      <footer className="table-window-footer"><span>Minimizar preserva a edição · arraste o título</span><button type="button" aria-label={`Redimensionar ${title}`} onPointerDown={event => start(event, true)} onPointerMove={move} onPointerUp={event => finish(event)} onPointerCancel={event => finish(event, true)} onKeyDown={event => keyboard(event, true)}>◢</button></footer>
    </section>
    {!open && <button type="button" className="table-window-restore" ref={restoreRef} onClick={onRestore}>{title} · Abrir</button>}
  </>;
}
