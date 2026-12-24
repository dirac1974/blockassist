import { useRef, useState } from 'react';
import { useT } from '@/i18n';
import { RideError } from '@/ports';
import { useExplain } from '@/state';

export interface Try {
  busy: boolean;
  error: string | null; // words for the person
  run: (work: () => Promise<unknown>) => Promise<boolean>;
}

/** One action at a time: a second tap waits its turn, and a refusal becomes a plain sentence. */
export function useTry(): Try {
  const t = useT('driver');
  const explain = useExplain();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  return {
    busy,
    error,
    async run(work) {
      if (running.current) return false;
      running.current = true;
      setBusy(true);
      setError(null);
      try {
        await work();
        return true;
      } catch (e) {
        const why = explain(e);
        setError(why ? [why.title, why.body].filter(Boolean).join('. ') : t(e instanceof RideError ? 'error.moved' : 'error.other'));
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
  };
}
