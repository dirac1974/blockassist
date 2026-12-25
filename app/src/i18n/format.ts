import type { Lang } from './dictionary';

// Money comes from the core: import { formatUsd } from '@blockassist/core'.

const LOCALE: Record<Lang, string> = { en: 'en-US', es: 'es-US' };

/** "2:14 PM" */
export const clock = (ms: number, lang: Lang) => new Date(ms).toLocaleTimeString(LOCALE[lang], { hour: 'numeric', minute: '2-digit' });

/** "Tuesday, December 23" */
export const longDay = (ms: number, lang: Lang) => new Date(ms).toLocaleDateString(LOCALE[lang], { weekday: 'long', month: 'long', day: 'numeric' });

const PARTS: Record<Lang, [night: string, morning: string, afternoon: string, evening: string]> = {
  en: ['night', 'morning', 'afternoon', 'evening'],
  es: ['por la noche', 'por la mañana', 'por la tarde', 'por la noche'],
};
/** "evening", "por la noche": as much of the time as may be told about somebody else's ride. */
export function partOfDay(ms: number, lang: Lang): string {
  const hour = new Date(ms).getHours();
  return PARTS[lang][hour < 5 ? 0 : hour < 12 ? 1 : hour < 17 ? 2 : hour < 21 ? 3 : 0];
}

/** Inside a sentence: "Sunday" for a day in the week ahead, "Sunday, December 27" for any other. */
export const dayName = (ms: number, now: number, lang: Lang): string => {
  const away = daysFrom(ms, now);
  return away > 1 && away < 7 ? new Date(ms).toLocaleDateString(LOCALE[lang], { weekday: 'long' }) : longDay(ms, lang);
};

/** Spanish writes days in lower case, also where a line starts. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Whole calendar days from `now` to `ms` on this phone: 0 today, 1 tomorrow, -1 yesterday. */
export function daysFrom(ms: number, now: number): number {
  const midnight = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  return Math.round((midnight(ms) - midnight(now)) / 86_400_000);
}

export const miles = (meters: number) => Math.round((meters / 1609.344) * 10) / 10;
export const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));
