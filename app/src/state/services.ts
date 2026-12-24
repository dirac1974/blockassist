// The only file that chooses adapters. Everything else sees the ports.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomBytes } from 'expo-crypto';
import { createGeo } from '../adapters/geo';
import { cleanPractice, createSimServices, isPersonal, type WatchStorage } from '../adapters/sim';
import type { Lang } from '../i18n';
import type { Services } from '../ports';
import { townAddress, wantsTown } from './mode';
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

/** One tab after the other. Browsers without locks, and phones, just go on: there it can cost an error message at most. */
const alone = <T>(name: string, work: () => Promise<T>): Promise<T> =>
  (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(`blockassist-town.${name}`, work) as Promise<T> : work());

/** Half-written words that a browser keeps for one tab only. The other tabs cannot remove them. */
function forgetTab(): void {
  // Only after the screens have closed what belonged to the old account: they save it once more when they close.
  setTimeout(() => {
    try {
      for (const key of Object.keys(sessionStorage).filter(isPersonal)) sessionStorage.removeItem(key);
    } catch { /* phones have none, and some browsers block it */ }
  }, 0);
}

/** Drives that were saved with the test program. Its code is loaded only if there is something. */
async function cleanOther(): Promise<void> {
  const keys = await AsyncStorage.getAllKeys().catch(() => []);
  if (keys.some((key) => key.startsWith('blockassist-town.world'))) await (await import('../adapters/town')).cleanTown(AsyncStorage, Date.now());
}

/** Opens the services once for the whole app. */
export const opener = createOpener(async (startClean): Promise<Services> => {
  const options = {
    storage: AsyncStorage, random: Math.random, randomBytes: getRandomBytes, realNow: Date.now, language: () => language, watch: watchTabs, startClean, forget: forgetTab, ...createGeo(),
  };
  if (!await wantsTown()) {
    const services = await createSimServices(options);
    void cleanOther();
    return services;
  }
  // The person has chosen the test program on this computer. Loaded only then, and never given up for the other by itself.
  const { createLink, createTownServices } = await import('../adapters/town');
  void cleanPractice(AsyncStorage, Date.now());
  return createTownServices({ ...options, alone, link: createLink(townAddress()!, (url, init) => fetch(url, init)) });
});
