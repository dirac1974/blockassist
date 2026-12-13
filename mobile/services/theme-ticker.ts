// Re-evaluates the night/day theme on a timer and whenever the app returns to
// the foreground, so a screen left open across 22:00 / 05:00 flips theme.

import { AppState } from 'react-native';
import { NightTheme, isNightTime, themeFor } from './night-mode';

export const THEME_RECHECK_MS = 60_000;

export interface ThemeState {
  theme: NightTheme;
  night: boolean;
}

export function themeStateAt(at: Date = new Date()): ThemeState {
  return { theme: themeFor(at), night: isNightTime(at) };
}

/** Calls onChange only when night/day actually flips. Returns an unsubscribe. */
export function watchNightTheme(
  onChange: (s: ThemeState) => void,
  now: () => Date = () => new Date(),
  intervalMs: number = THEME_RECHECK_MS,
): () => void {
  let night = isNightTime(now());
  const check = (): void => {
    const next = themeStateAt(now());
    if (next.night !== night) {
      night = next.night;
      onChange(next);
    }
  };
  const id = setInterval(check, intervalMs);
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') check();
  });
  return () => {
    clearInterval(id);
    sub.remove();
  };
}
