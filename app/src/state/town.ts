import { useSyncExternalStore } from 'react';
import type { TownServices, TownState, Trouble } from '../adapters/town'; // types only: that code is loaded when it is used
import { useT } from '../i18n';
import { RideError } from '../ports';
import { useServices } from './ServicesProvider';

/** Null unless the app is connected to the test program on this computer. */
export const townOf = (services: object): TownState | null => (services as Partial<TownServices>).town ?? null;

export function useTownTrouble(): Trouble | null {
  const services = useServices();
  const read = () => townOf(services)?.trouble() ?? null;
  return useSyncExternalStore(services.account.subscribe, read, read);
}

/** The person has asked for a new beginning there, and no town has answered yet. */
export function useStartingAgain(): boolean {
  const services = useServices();
  const read = () => townOf(services)?.startingAgain() ?? false;
  return useSyncExternalStore(services.account.subscribe, read, read);
}

/** `title` is null where the page's own words for "that did not work" are right. */
export interface Explained { title: string | null; body: string }

/** What the test program has to do with it when something did not work. Null if nothing, and always in plain practice. */
export function useExplain(): (error: unknown) => Explained | null {
  const t = useT('town');
  return (error) => {
    switch (error instanceof RideError ? error.code : '') {
      case 'no_answer': return { title: null, body: t('error.silent') };
      case 'not_known_yet': return { title: t('error.unknownTitle'), body: t('error.unknown') };
      case 'not_genuine': return { title: null, body: t('error.wrong') };
      case 'town_full': return { title: null, body: t('error.full') };
      case 'town_restarted': return { title: null, body: t('error.restarted') };
      case 'no_driver': return { title: null, body: t('error.noDriver') };
      default: return null;
    }
  };
}
