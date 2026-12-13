import type { BlockAssistClient } from '@blockassist/sdk';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Connection } from '@solana/web3.js';
import { createContext, useContext, useEffect, useState } from 'react';
import type { ConsoleEnv } from './env';

export interface Deps {
  env: ConsoleEnv;
  connection: Connection;
  client: BlockAssistClient;
  supabase: SupabaseClient | null;
}

export const DepsContext = createContext<Deps | null>(null);

export function useDeps(): Deps {
  const d = useContext(DepsContext);
  if (!d) throw new Error('DepsContext missing');
  return d;
}

// Unix seconds, re-rendered every `everyMs`.
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
