// The only file that chooses adapters. Everything else sees the ports.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createGeo } from '../adapters/geo';
import { createSimServices } from '../adapters/sim';
import type { Lang } from '../i18n';
import type { Services } from '../ports';

let language: Lang = 'en';
/** The language simulated people write in from now on. */
export const setServicesLanguage = (lang: Lang): void => { language = lang; };

let opened: Promise<Services> | null = null;

/** Opens the services once for the whole app. */
export const openServices = (): Promise<Services> =>
  (opened ??= createSimServices({ storage: AsyncStorage, random: Math.random, realNow: Date.now, language: () => language, ...createGeo() }));
