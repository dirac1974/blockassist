import { formatUsd, RULES, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { noneDrawn } from '../problem/sides';
import { whyCancelled } from './Cancelled';
import { oneStop, useWhen } from './when';

/** How a ride was paid for, or why it is not yet: one short title and the reason, for every way a ride can stand. */
export function useSettled(): (ride: Ride, now: number) => { title: string; why: string } {
  const t = useT('rider');
  const when = useWhen();
  return (ride, now) => {
    const name = ride.driver?.firstName ?? '';
    const { settlement } = ride;
    if (!settlement) {
      switch (ride.state) {
        case 'agreeing': return { title: t('settled.agreeing', { name }), why: t('settled.held') };
        case 'panel': return ride.problem?.panel?.phase === 'failed'
          ? { title: t(`settled.fallback${noneDrawn(ride.problem.panel)}`), why: oneStop(t('settled.ruleOpen', { time: when(ride.stateDeadlineAt ?? now, now) })) }
          : { title: t('settled.panelOpen'), why: t('settled.held') };
        case 'safety_hold': return { title: t('settled.safety'), why: t(ride.held?.by === 'rider' ? 'settled.safetyMine' : 'settled.safetyOther') };
        default: return { title: t('settled.ended'), why: t('settled.endedHelp', { name, time: when(ride.stateDeadlineAt ?? now, now) }) };
      }
    }
    const { how, refundCents, driverCents, at } = settlement;
    const time = when(at, now);
    const shares = refundCents > 0
      ? t('settled.back', { amount: formatUsd(refundCents), name, rest: formatUsd(driverCents) })
      : t('settled.noBack', { name, rest: formatUsd(driverCents) });
    switch (how) {
      case 'all_good': return { title: t('settled.good'), why: oneStop(t('settled.goodHelp', { name, time })) };
      case 'auto': {
        const { payoutAfterEndedByTimeout, payoutAfterEndedByPerson } = RULES.clocks;
        const count = (ride.endedBy === 'timeout' ? payoutAfterEndedByTimeout : payoutAfterEndedByPerson) / (24 * 3600);
        return { title: t('settled.auto'), why: oneStop(t('settled.autoHelp', { name, time, count })) };
      }
      case 'agreed': return { title: t('settled.agreed', { name }), why: shares };
      case 'conceded': {
        const title = settlement.concededBy === 'driver' ? t('settled.gaveBack', { name }) : ride.problem?.reportedBy === 'driver' ? t('settled.paidAll') : t('settled.dropped');
        return { title, why: shares };
      }
      case 'panel': return { title: t('settled.panel'), why: shares };
      case 'fallback': {
        const why = ride.startedAt === null ? t('settled.fallbackNever') : refundCents > 0 ? `${t('settled.fallbackOffer', { name })} ${shares}` : t('settled.fallbackHelp', { name });
        return { title: t(`settled.fallback${noneDrawn(ride.problem?.panel)}`), why };
      }
      case 'cancelled': {
        const key = ({ you: 'settled.byYou', driver: 'settled.byDriver', waited: 'settled.byDriver', nobody: 'settled.byNobody', clock: 'settled.byClock' } as const)[whyCancelled(ride)];
        return { title: t('settled.cancelled'), why: t(key, { name }) };
      }
    }
  };
}
