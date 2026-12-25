import { clock, daysFrom, longDay, useLanguage, useT, type Lang } from '@/i18n';

/** Spanish says "a la 1:05" but "a las 2:05"; the sentences leave room for it. */
export function atTime(ms: number, lang: Lang): string {
  const time = clock(ms, lang);
  return lang === 'es' ? `${/^1\D/.test(time) ? 'la' : 'las'} ${time}` : time;
}

/** "tomorrow at 2:14 PM" */
export function useWhen(): (ms: number, now: number) => string {
  const { lang } = useLanguage();
  const t = useT('driver');
  return (ms, now) => {
    const time = atTime(ms, lang);
    const days = daysFrom(ms, now);
    if (days === 0) return t('when.today', { time });
    return days === 1 ? t('when.tomorrow', { time }) : t('when.day', { day: longDay(ms, lang), time });
  };
}
