// The only file that chooses adapters. Everything else sees the ports.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createGeo } from '../adapters/geo';
import { createSimServices, type WatchStorage } from '../adapters/sim';
import type { Lang } from '../i18n';
import type { Services } from '../ports';
import { createOpener } from './opener';

let language: Lang = 'en';
/** The language simulated people write in from now on. */
export const setServicesLanguage = (lang: Lang): void => { language = lang; };

// Browsers tell every other tab when one of them saves. Phones have no tabs and no such event.
const watchTabs: WatchStorage = (key, changed) => {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  const listener = (event: StorageEvent) => { if (event.key === key) changed(event.newValue); };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
};

/** Opens the services once for the whole app. */
export const opener = createOpener((startClean): Promise<Services> => createSimServices({
  storage: AsyncStorage, random: Math.random, realNow: Date.now, language: () => language, watch: watchTabs, startClean, ...createGeo(),
}));
