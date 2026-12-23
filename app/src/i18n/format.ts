import type { Lang } from './dictionary';

// Money comes from the core: import { formatUsd } from '@blockassist/core'.

const LOCALE: Record<Lang, string> = { en: 'en-US', es: 'es-US' };

/** "2:14 PM" */
export const clock = (ms: number, lang: Lang) => new Date(ms).toLocaleTimeString(LOCALE[lang], { hour: 'numeric', minute: '2-digit' });

/** "Tuesday, December 23" */
export const longDay = (ms: number, lang: Lang) => new Date(ms).toLocaleDateString(LOCALE[lang], { weekday: 'long', month: 'long', day: 'numeric' });

/** Whole calendar days from `now` to `ms` on this phone: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFrom(ms: number, now: number): number {
  const midnight = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  return Math.round((midnight(ms) - midnight(now)) / 86_400_000);
}

export const miles = (meters: number) => Math.round((meters / 1609.344) * 10) / 10;
export const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
