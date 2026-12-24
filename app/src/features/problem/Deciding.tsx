import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Notice, Screen, Text } from '@/ui';
import { BothSides } from './BothSides';
import { DangerRow } from './DangerRow';
import { GiveIn, type GivingIn } from './GiveIn';
import { panelTitle } from './news';
import { Seats } from './Seats';
import { SkipWait } from './SkipWait';
import { Story } from './Story';
import { ruleOf } from './storyOf';
import { useRideBackground } from './useRideBackground';
import { useWhen } from './when';

/** Until the neighbors are drawn, while they are asked and while they decide. There is nothing to do here, and the page says so. */
export function Deciding({ ride, role, givingIn }: { ride: Ride; role: Role; givingIn: GivingIn }) {
  const t = useT('problem');
  const { round, phase, phaseEndsAt, seats } = ride.problem!.panel!;
  const when = useWhen()(phaseEndsAt);
  const again = round > 0;
  const words = {
    waiting: { lead: again ? t('panel.waitAgain', { when }) : t('panel.waitLead', { when }), note: t('panel.waitNote') },
    seating: { lead: again ? t('panel.again') : t('panel.findingLead'), note: t('panel.findingUntil', { when }) },
    failed: { lead: again ? t('panel.failedTwice', { when }) : t('panel.failedLists', { when }), note: null },
  }[phase as string] ?? { lead: t('panel.decidingLead', { when }), note: t('panel.sealed') };
  return (
    <Screen
      key={`${round}-${phase}`} // each phase starts at the top of the page
      back
      title={panelTitle(ride.problem!.panel!, t)}
      lead={words.lead}
      map={useRideBackground(ride, role)}
    >
      {phase === 'failed' ? <Notice title={ruleOf(ride, t)} /> : <Seats phase={phase} count={seats.length} />}
      {words.note ? <Text>{words.note}</Text> : null}
      <SkipWait rideId={ride.id} />
      <Story ride={ride} role={role} />
      <BothSides ride={ride} role={role} />
      <GiveIn ride={ride} role={role} givingIn={givingIn} />
      <DangerRow rideId={ride.id} />
    </Screen>
  );
}
