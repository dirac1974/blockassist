import { useIsFocused } from 'expo-router';
import { useEffect, useRef, type RefObject } from 'react';
import type { HostInstance } from 'react-native';
import { isWeb } from './theme';

/** What a title is about, without the minutes that tick: "6 minutes away" and "1 minute away" are the same page. */
export const pageSubject = (title: string) => title.replace(/\d+\s*\S*/g, '#');

let firstPageShown = false;
let last: Element | null = null; // what had the focus most recently
if (isWeb && typeof document !== 'undefined') document.addEventListener('focusin', (e) => { last = e.target as Element; });

const shown = (el: Element) => el.isConnected && el.getClientRects().length > 0;

/**
 * Web: puts the reader at the heading of a new page, and also when the control they were on disappears because the page
 * moved on by itself. The first page keeps the browser's own start, and a focus that is still somewhere is left alone.
 */
export function useTitleFocus(): RefObject<HostInstance | null> {
  const ref = useRef<HostInstance>(null);
  const focused = useIsFocused();
  const here = useRef(false);
  const arriving = useRef(false);
  // After every render, because any of them can take the focused control away.
  useEffect(() => {
    if (!isWeb) return;
    if (!focused) { here.current = false; return; }
    if (!here.current) {
      here.current = true;
      arriving.current = firstPageShown;
      firstPageShown = true;
    }
    const check = () => {
      const active = document.activeElement;
      const lost = !active || active === document.body || !shown(active);
      if (lost && (arriving.current || (last && !shown(last)))) (ref.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
      arriving.current = false;
    };
    const frame = requestAnimationFrame(check);
    const later = setTimeout(check, 150); // a dialog that closes hands the focus back a moment after the page changed
    return () => { cancelAnimationFrame(frame); clearTimeout(later); };
  });
  return ref;
}
