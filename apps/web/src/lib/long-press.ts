import { useRef } from 'react';

/**
 * Press and hold (about half a second) or right-click to open something, such as a comment's
 * options (PK's list, 20 Dec 2026: no ⋯ button on each comment). Moving the finger, as when
 * scrolling, cancels the hold. A click straight after a hold is swallowed so a link under the
 * finger doesn't open too.
 */
export function useLongPress(onHold: () => void, ms = 450) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const held = useRef(false);
  const clear = () => { if (timer.current) window.clearTimeout(timer.current); timer.current = null; start.current = null; };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      held.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => { held.current = true; timer.current = null; onHold(); }, ms);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); clear(); onHold(); },
    onClickCapture: (e: React.MouseEvent) => { if (held.current) { e.preventDefault(); e.stopPropagation(); held.current = false; } },
  };
}
