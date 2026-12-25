import { useCallback } from 'react';
import { capital, clock, dayName, daysFrom, longDay, useLanguage, useT } from '@/i18n';
import { useNow } from '@/state';

/** Inside a sentence: "tomorrow at 2:40 PM", "Friday at 9:00 AM". */
export function useWhen(day: 'when.day' | 'when.onDay' = 'when.day'): (ms: number) => string {
  const t = useT('problem');
  const { lang } = useLanguage();
  const days = useNowDay();
  return useCallback((ms) => {
    const time = clock(ms, lang);
    const away = daysFrom(ms, days);
    if (away === 0) return t('when.today', { time });
    if (away === 1) return t('when.tomorrow', { time });
    if (away === -1) return t('when.yesterday', { time });
    return t(day, { day: dayName(ms, days, lang), time });
  }, [t, lang, days, day]);
}

/** On its own line: "Tomorrow, 2:40 PM". */
export function useStamp(): (ms: number) => string {
  const t = useT('common');
  const { lang } = useLanguage();
  const days = useNowDay();
  return useCallback((ms) => {
    const away = daysFrom(ms, days);
    const day = away === 0 ? t('time.today') : away === 1 ? t('time.tomorrow') : away === -1 ? t('time.yesterday') : capital(longDay(ms, lang));
    return t('time.dayAndTime', { day, time: clock(ms, lang) });
  }, [t, lang, days]);
}

/** The start of today, so that words about dates are only made again when the day changes. */
function useNowDay(): number {
  return new Date(useNow()).setHours(0, 0, 0, 0);
}
