import { useCallback, useEffect, useState } from 'react';
import type { Bps, ProblemKind } from '@blockassist/core';

export type Step = 'danger' | 'what' | 'fair' | 'words' | 'check';

export interface Draft {
  step: Step | null; // null: the questions are not open
  kind: ProblemKind | null;
  back: Bps | null; // the share that should go back; 0 = "I just want it known"
  words: string;
}

const EMPTY: Draft = { step: null, kind: null, back: null, words: '' };
const memory = new Map<string, Draft>();
const keyOf = (rideId: string) => `blockassist.report.${rideId}`;

// Browsers forget memory on a reload, so half-written words also go where this tab, and only this tab, keeps them.
const session = (): Storage | null => {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
};

function read(rideId: string): Draft {
  const known = memory.get(rideId);
  if (known) return known;
  try {
    const saved: unknown = JSON.parse(session()?.getItem(keyOf(rideId)) ?? 'null');
    return typeof saved === 'object' && saved !== null ? { ...EMPTY, ...saved } : EMPTY;
  } catch {
    return EMPTY;
  }
}

function write(rideId: string, draft: Draft): void {
  memory.set(rideId, draft);
  try { session()?.setItem(keyOf(rideId), JSON.stringify(draft)); } catch { /* full or private: memory still has it */ }
}

export function useDraft(rideId: string): { draft: Draft; change: (patch: Partial<Draft>) => void; clear: () => void } {
  const [draft, setDraft] = useState(() => read(rideId));
  const put = useCallback((next: Draft) => { write(rideId, next); setDraft(next); }, [rideId]);
  // Leaving the page keeps the answers but not the place: the next visit starts with the safety question again.
  useEffect(() => () => write(rideId, { ...read(rideId), step: null }), [rideId]);
  return {
    draft,
    change: useCallback((patch) => put({ ...read(rideId), ...patch }), [put, rideId]),
    clear: useCallback(() => put(EMPTY), [put]),
  };
}
