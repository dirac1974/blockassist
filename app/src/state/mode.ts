// Which of the two is behind the app: plain practice, or the test program on this computer. Only the person changes it.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { eraseDrafts } from '../adapters/sim/storage';
import { STORAGE_KEY } from '../adapters/sim/engine';
import { isPersonal } from '../adapters/sim';
import { isThisComputer } from '../adapters/town/link';

const CHOICE = 'blockassist-town.on'; // practice mode erases only names that begin with "blockassist."

/** Where the town would be: under the address of this page, and only if the page itself comes from this computer. */
export function townAddress(): string | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const { origin, hostname } = window.location;
  return isThisComputer(hostname) ? `${origin}/town` : null;
}

export const wantsTown = async (): Promise<boolean> => townAddress() !== null && (await AsyncStorage.getItem(CHOICE).catch(() => null)) === 'yes';

/** Whether something answers there. What it says is checked later, before anything is done with it. */
export async function townAnswers(): Promise<boolean> {
  const url = townAddress();
  if (!url) return false;
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"call":"hello","ask":{}}' });
    return response.ok && 'ok' in (await response.json() as object);
  } catch {
    return false;
  }
}

/** Opens the app again from the start with the other one behind it. Nothing half-written comes along. */
export async function switchTo(what: 'town' | 'practice'): Promise<void> {
  if (what === 'town') await AsyncStorage.setItem(CHOICE, 'yes');
  else await AsyncStorage.removeItem(CHOICE);
  await eraseDrafts(AsyncStorage, STORAGE_KEY);
  try {
    for (const key of Object.keys(sessionStorage).filter(isPersonal)) sessionStorage.removeItem(key);
  } catch { /* some browsers block it */ }
  window.location.assign('/');
}
