// STORE-001: typed wrapper over expo-secure-store.
//
// Two domains right now:
//   - TouristPrefs (LV-004): language, isTourist flag, optional dates + hometown.
//   - EmergencyContacts (LV-005): up to 3 phone numbers + names + relation.
//
// All values are JSON-serialized before storage. Validation lives in the
// parse functions so corrupted writes return null (caller falls back to
// defaults) rather than crashing the app.

import * as SecureStore from 'expo-secure-store';
import { DEFAULT_TOURIST_PREFS, Language, TouristPrefs } from '../services/tourist-mode';

const KEY_TOURIST_PREFS = 'blockassist:tourist-prefs:v1';
const KEY_EMERGENCY_CONTACTS = 'blockassist:emergency-contacts:v1';

// Contacts are read by the background safety task while the phone is locked.
const CONTACTS_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string; // E.164 format expected, validated at write time
  relation?: string;
}

export const MAX_EMERGENCY_CONTACTS = 3;

// --------------------------------------------------------------------------
// Tourist prefs.
// --------------------------------------------------------------------------

export async function loadTouristPrefs(): Promise<TouristPrefs> {
  const raw = await SecureStore.getItemAsync(KEY_TOURIST_PREFS);
  if (!raw) return DEFAULT_TOURIST_PREFS;
  return parseTouristPrefs(raw) ?? DEFAULT_TOURIST_PREFS;
}

export async function saveTouristPrefs(prefs: TouristPrefs): Promise<void> {
  await SecureStore.setItemAsync(KEY_TOURIST_PREFS, JSON.stringify(prefs));
}

export async function clearTouristPrefs(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_TOURIST_PREFS);
}

export function parseTouristPrefs(raw: string): TouristPrefs | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const p = parsed as Record<string, unknown>;
  if (typeof p.isTourist !== 'boolean') return null;
  if (!isLanguage(p.language)) return null;
  return {
    isTourist: p.isTourist,
    language: p.language,
    arrivalDate: typeof p.arrivalDate === 'string' ? p.arrivalDate : undefined,
    departureDate: typeof p.departureDate === 'string' ? p.departureDate : undefined,
    hometownCity: typeof p.hometownCity === 'string' ? p.hometownCity : undefined,
    lastConfirmedAt: typeof p.lastConfirmedAt === 'string' ? p.lastConfirmedAt : undefined,
  };
}

function isLanguage(v: unknown): v is Language {
  return v === 'en' || v === 'es' || v === 'zh';
}

// --------------------------------------------------------------------------
// Emergency contacts.
// --------------------------------------------------------------------------

export async function loadEmergencyContacts(): Promise<EmergencyContact[]> {
  const raw = await SecureStore.getItemAsync(KEY_EMERGENCY_CONTACTS, CONTACTS_STORE_OPTIONS);
  if (!raw) return [];
  return parseEmergencyContacts(raw) ?? [];
}

/**
 * Keep only well-formed contacts (valid id/name/phone), then cap at MAX.
 * Applied on write so persisted data survives a reload unchanged — previously
 * validation lived only on the read path, so a save could "succeed" and then
 * silently drop contacts on next load (data loss in a safety-critical feature).
 */
export function sanitizeEmergencyContacts(contacts: EmergencyContact[]): EmergencyContact[] {
  const out: EmergencyContact[] = [];
  for (const c of contacts) {
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.phone !== 'string') continue;
    const phone = normalizePhone(c.phone);
    if (!phone) continue;
    out.push({
      id: c.id,
      name: c.name,
      phone,
      relation: typeof c.relation === 'string' ? c.relation : undefined,
    });
    if (out.length >= MAX_EMERGENCY_CONTACTS) break;
  }
  return out;
}

export async function saveEmergencyContacts(contacts: EmergencyContact[]): Promise<void> {
  const clean = sanitizeEmergencyContacts(contacts);
  await SecureStore.setItemAsync(KEY_EMERGENCY_CONTACTS, JSON.stringify(clean), CONTACTS_STORE_OPTIONS);
}

export async function clearEmergencyContacts(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_EMERGENCY_CONTACTS, CONTACTS_STORE_OPTIONS);
}

export function parseEmergencyContacts(raw: string): EmergencyContact[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const out: EmergencyContact[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.phone !== 'string') continue;
    const phone = normalizePhone(c.phone);
    if (!phone) continue;
    out.push({
      id: c.id,
      name: c.name,
      phone,
      relation: typeof c.relation === 'string' ? c.relation : undefined,
    });
    if (out.length >= MAX_EMERGENCY_CONTACTS) break;
  }
  return out;
}

/**
 * Normalise to E.164 or return null. Accepted:
 *   - US/NANP: 10 digits, or 11 digits starting with 1 (optional leading +);
 *   - other international numbers written with a leading + (8-15 digits).
 * Spaces, dashes, dots and parentheses are ignored; any other character
 * (letters included) rejects the number.
 */
export function normalizePhone(phone: string): string | null {
  const trimmed = phone.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 10 && !plus) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (plus && !digits.startsWith('1') && digits.length >= 8 && digits.length <= 15) return `+${digits}`;
  return null;
}

export function isValidPhone(phone: string): boolean {
  return normalizePhone(phone) !== null;
}
