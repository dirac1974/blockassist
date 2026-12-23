import { useCallback, useState } from 'react';
import { errorText } from './useResource';

export type TxState = { busy: string | null; error: string | null; lastSignature: string | null };
export const IDLE: TxState = { busy: null, error: null, lastSignature: null };

// One wallet action at a time; the label of the running action doubles as the busy flag.
export async function runTx<R>(
  label: string,
  state: TxState,
  set: (s: TxState) => void,
  fn: () => Promise<R>,
  signatureOf: (r: R) => string | null = (r) => (typeof r === 'string' ? r : null),
): Promise<R | undefined> {
  if (state.busy) return undefined;
  set({ busy: label, error: null, lastSignature: state.lastSignature });
  try {
    const r = await fn();
    set({ busy: null, error: null, lastSignature: signatureOf(r) ?? state.lastSignature });
    return r;
  } catch (e) {
    set({ busy: null, error: errorText(e), lastSignature: state.lastSignature });
    return undefined;
  }
}

export function useTxAction(): TxState & {
  run: <R>(label: string, fn: () => Promise<R>, signatureOf?: (r: R) => string | null) => Promise<R | undefined>;
} {
  const [state, setState] = useState<TxState>(IDLE);
  const run = useCallback(
    <R,>(label: string, fn: () => Promise<R>, signatureOf?: (r: R) => string | null) => runTx(label, state, setState, fn, signatureOf),
    [state],
  );
  return { ...state, run };
}
