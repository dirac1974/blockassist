import type { Ride } from '@blockassist/core';
import { capital, daysFrom, longDay, miles, partOfDay, useLanguage, useT } from '@/i18n';
import { areaOf } from './areas';

/** What a ride that is over is called on the driver's side: the area the offer named, and how far it went. Never who or where. */
export function useRideTitle(): (ride: Ride) => string {
  const t = useT('driver');
  const common = useT('common');
  return (ride) => t('earnings.ride', { area: t(areaOf(ride.pickup.at).key), miles: common('distance.miles', { count: miles(ride.route.meters) }) });
}

/** "Today, evening": when it was, as far as the driver's lists say it. */
export function useRoughDay(): (ms: number, now: number) => string {
  const t = useT('common');
  const { lang } = useLanguage();
  return (ms, now) => {
    const away = daysFrom(ms, now);
    return t('time.dayAndTime', { day: away === 0 ? t('time.today') : away === -1 ? t('time.yesterday') : capital(longDay(ms, lang)), time: partOfDay(ms, lang) });
  };
}
