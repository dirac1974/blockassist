import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';
import type { Place } from '@blockassist/core';
import type { Account, RideNetwork } from '@/ports';
import { useMe } from '@/state';

export type Quoted = Awaited<ReturnType<RideNetwork['quote']>>;

/** The ride somebody is putting together: kept on the phone, so closing or reloading the page loses nothing. */
export interface Draft {
  owner: string; // whose trip this is, so that nobody else who uses this phone sees where they were going
  to: Place | null;
  from: Place | null;
  byHand: boolean; // this person wants to choose the pickup, so do not look for them
  quoted: Quoted | null; // the price already shown for exactly this trip. It must not be made again, because it could come out higher
}

const KEY = 'blockassist.trip';
const EMPTY: Draft = { owner: '', to: null, from: null, byHand: false, quoted: null };

let draft: Draft | null = null; // null until storage has answered
let reading = false;
const listeners = new Set<() => void>();

function put(next: Draft): void {
  draft = next;
  for (const listener of [...listeners]) listener();
}

function save(next: Draft): void {
  put(next);
  const saved = next.to ? AsyncStorage.setItem(KEY, JSON.stringify(next)) : AsyncStorage.removeItem(KEY);
  saved.catch(() => {}); // still works for as long as the app is open
}

const isPlace = (x: Place | null | undefined): x is Place => typeof x?.name === 'string' && Array.isArray(x.at) && x.at.length === 2;

function parse(text: string | null): Draft {
  try {
    const { owner, to, from, byHand, quoted } = JSON.parse(text ?? '{}') as Partial<Draft>;
    if (!isPlace(to) || typeof owner !== 'string') return EMPTY;
    if (!isPlace(from)) return { ...EMPTY, owner, to, byHand: byHand === true };
    const priced = typeof quoted?.quote?.totalCents === 'number' && Array.isArray(quoted.route?.points);
    return { ...EMPTY, owner, to, from, quoted: priced ? quoted! : null };
  } catch {
    return EMPTY;
  }
}

function read(): void {
  if (reading) return;
  reading = true;
  AsyncStorage.getItem(KEY).catch(() => null).then((text) => { if (!draft) put(parse(text)); });
}

type Me = ReturnType<Account['me']>;
/** The name counts too: in practice mode the account after "Start over" has the same id. */
const ownerOf = (me: Me): string | null => (me?.onboarded ? `${me.id} ${me.firstName}` : null);

const sameGoal = (): Draft => ({ ...EMPTY, owner: draft?.owner ?? '', to: draft?.to ?? null });
export const goingTo = (me: Me, to: Place): void => save({ ...EMPTY, owner: ownerOf(me) ?? '', to });
export const pickedUpAt = (from: Place | null): void => save({ ...sameGoal(), from });
export const choosePickup = (): void => save({ ...sameGoal(), byHand: true });
export const priced = (quoted: Quoted | null): void => save({ ...(draft ?? EMPTY), quoted });
export const sameTrip = (me: Me, to: Place, from: Place): void => save({ ...EMPTY, owner: ownerOf(me) ?? '', to, from });
export const clearDraft = (): void => { if (draft !== EMPTY) save(EMPTY); };

/** Null for the moment it takes to read what was saved. */
export function useDraft(): Draft | null {
  const owner = ownerOf(useMe());
  const kept = useSyncExternalStore(watch, () => draft, () => draft);
  const foreign = Boolean(kept?.to) && kept!.owner !== owner;
  useEffect(() => { if (foreign) clearDraft(); }, [foreign]);
  return foreign ? EMPTY : kept;
}

function watch(cb: () => void): () => void {
  listeners.add(cb);
  read();
  return () => { listeners.delete(cb); };
}
