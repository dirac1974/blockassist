import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from '../../test-mocks/react-native';
import { THEME_RECHECK_MS, watchNightTheme } from '../theme-ticker';
import { DARK_THEME, LIGHT_THEME } from '../night-mode';

// 21:59 and 22:01 Las Vegas time (PST, UTC-8) on 2026-01-15.
const BEFORE_NIGHT = new Date('2026-01-16T05:59:00Z');
const AFTER_NIGHT = new Date('2026-01-16T06:01:00Z');

describe('watchNightTheme', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('flips to the dark theme on the timer when 22:00 passes', () => {
    let now = BEFORE_NIGHT;
    const onChange = vi.fn();
    const stop = watchNightTheme(onChange, () => now);
    vi.advanceTimersByTime(THEME_RECHECK_MS);
    expect(onChange).not.toHaveBeenCalled();
    now = AFTER_NIGHT;
    vi.advanceTimersByTime(THEME_RECHECK_MS);
    expect(onChange).toHaveBeenCalledWith({ theme: DARK_THEME, night: true });
    stop();
  });

  it('re-evaluates when the app returns to the foreground', () => {
    let now = AFTER_NIGHT;
    const onChange = vi.fn();
    const stop = watchNightTheme(onChange, () => now);
    now = new Date('2026-01-16T13:30:00Z'); // 05:30 LV: day
    AppState.__emit('active');
    expect(onChange).toHaveBeenCalledWith({ theme: LIGHT_THEME, night: false });
    stop();
  });

  it('unsubscribe stops the timer and the AppState listener', () => {
    const before = AppState.__listenerCount();
    const onChange = vi.fn();
    let now = BEFORE_NIGHT;
    const stop = watchNightTheme(onChange, () => now);
    expect(AppState.__listenerCount()).toBe(before + 1);
    stop();
    expect(AppState.__listenerCount()).toBe(before);
    now = AFTER_NIGHT;
    vi.advanceTimersByTime(THEME_RECHECK_MS * 3);
    expect(onChange).not.toHaveBeenCalled();
  });
});
