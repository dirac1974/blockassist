import { useCallback, useRef, useState } from 'react';
import { RideError, type RideAction } from '@/ports';
import { useExplain, useServices, type Explained } from '@/state';

export type Trouble = 'error' | 'moved' | 'changed' | Explained;

/** Sends one action at a time and turns a refusal into something a page can explain. */
export function useAct(rideId: string): { act: (action: RideAction) => Promise<boolean>; busy: boolean; trouble: Trouble | null } {
  const { network } = useServices();
  const explain = useRef(useExplain());
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const act = useCallback(async (action: RideAction) => {
    setBusy(true);
    setTrouble(null);
    try {
      await network.act(rideId, action);
      return true;
    } catch (error) {
      const code = error instanceof RideError ? error.code : '';
      setTrouble(explain.current(error) ?? (code === 'offer_changed' ? 'changed' : code === 'not_allowed_now' ? 'moved' : 'error'));
      return false;
    } finally {
      setBusy(false);
    }
  }, [network, rideId]);
  return { act, busy, trouble };
}
