import { useEffect, useRef, type RefObject } from 'react';

import type { ViewElement, WebInput } from './useWebInput';

const STEP = 80; // px per arrow key

// Mouse wheel and keyboard. The wheel listener must be able to stop the page from scrolling, which
// React's own onWheel cannot do.
export function useWebInput(box: RefObject<ViewElement | null>, input: WebInput) {
  const latest = useRef(input);
  latest.current = input;
  const { enabled } = input;
  useEffect(() => {
    const el = box.current as unknown as HTMLElement | null;
    if (!el || !enabled) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      latest.current.onZoom(Math.max(-1, Math.min(1, -px / 350)), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    const key = (e: KeyboardEvent) => {
      if (e.target !== el || e.ctrlKey || e.metaKey || e.altKey) return;
      const { onPan, onZoom } = latest.current;
      if (e.key === 'ArrowLeft') onPan(STEP, 0);
      else if (e.key === 'ArrowRight') onPan(-STEP, 0);
      else if (e.key === 'ArrowUp') onPan(0, STEP);
      else if (e.key === 'ArrowDown') onPan(0, -STEP);
      else if (e.key === '+' || e.key === '=') onZoom(0.5);
      else if (e.key === '-') onZoom(-0.5);
      else return;
      e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('keydown', key);
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('keydown', key); };
  }, [box, enabled]);
}
