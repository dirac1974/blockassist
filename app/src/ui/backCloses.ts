import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';
import { isWeb } from './theme';

type Closer = { current: () => void };
const open: Closer[] = []; // the last one opened closes first

/**
 * While `active`, the phone's or browser's Back runs `close` and the page stays. For a view that lies over a page or
 * takes its place without an address of its own. `Sheet` and `ConfirmDialog` already do this.
 */
export function useBackCloses(active: boolean, close: () => void) {
  const closer = useRef(close);
  closer.current = close;
  useEffect(() => {
    if (!active) return;
    if (!isWeb) {
      const listening = BackHandler.addEventListener('hardwareBackPress', () => { closer.current(); return true; });
      return () => listening.remove();
    }
    keepRoom();
    open.push(closer);
    return () => { open.splice(open.indexOf(closer), 1); };
  }, [active]);
}

// Browsers offer no way to refuse Back. So it happens, unseen by the router, and is undone by going forward again.
interface Mark { first?: boolean; spare?: boolean }
interface WithNavigation { navigation?: { entries: () => { sameDocument: boolean }[]; currentEntry: { index: number } | null } }

let undoing = false;

/** Going forward again works only if Back stays in this page load. Where it would leave, a second entry for the same page goes on top. */
function keepRoom() {
  const { navigation } = window as unknown as WithNavigation;
  const before = navigation?.currentEntry ? navigation.entries()[navigation.currentEntry.index - 1] : undefined;
  const mark = window.history.state as Mark | null;
  if (before?.sameDocument || mark?.spare) return;
  // The router gives a page that replaces this one the same id, so the first entry is known by a mark of its own.
  window.history.replaceState({ ...mark, first: true }, '');
  window.history.pushState({ ...mark, first: false, spare: true }, '');
}

function onBack(e: PopStateEvent) {
  const mark = e.state as Mark | null;
  if (undoing) {
    undoing = false;
    e.stopImmediatePropagation();
  } else if (open.length > 0) {
    e.stopImmediatePropagation();
    undoing = true;
    window.history.forward();
    open[open.length - 1]!.current();
  } else if (mark?.first) {
    e.stopImmediatePropagation(); // from the second entry to the first: the same page, so go on to where Back would have led
    window.history.back();
  }
}

// Chrome runs the listeners of the window in the order they were added, capturing or not. This file is loaded before the
// router starts to listen, so it hears of Back first.
if (isWeb && typeof window !== 'undefined') window.addEventListener('popstate', onBack, { capture: true });
