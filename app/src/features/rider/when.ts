import { useMemo } from 'react';
import { clock, dayName, daysFrom, useLanguage, useT } from '@/i18n';

/** "tomorrow at 2:14 PM", to use inside a sentence. */
export function useWhen(): (ms: number, now: number) => string {
  const t = useT('rider');
  const { lang } = useLanguage();
  return useMemo(() => (ms, now) => {
    const one = new Date(ms).getHours() % 12 === 1; // Spanish: "a la 1:05", but "a las 2:05"
    const time = t(one ? 'when.atOne' : 'when.at', { time: clock(ms, lang) });
    switch (daysFrom(ms, now)) {
      case 0: return t('when.today', { time });
      case 1: return t('when.tomorrow', { time });
      case -1: return t('when.yesterday', { time });
      default: return t('when.day', { day: dayName(ms, now, lang), time });
    }
  }, [t, lang]);
}

/** Spanish times end in "a.m." or "p.m.", so a sentence that ends with one would get two stops. */
export const oneStop = (text: string): string => text.replace(/\.\.+/g, '.');

export { capital } from '@/i18n';
