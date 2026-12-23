import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Screen, Text } from '@/ui';
import { BothSides } from './BothSides';
import { DangerRow } from './DangerRow';
import { Seats } from './Seats';
import { SkipWait } from './SkipWait';
import { Story } from './Story';
import { useRideBackground } from './useRideBackground';
import { useWhen } from './when';

/** While the neighbors are asked and while they decide. There is nothing to do here, and the page says so. */
export function Deciding({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const when = useWhen();
  const panel = ride.problem!.panel!;
  const seating = panel.phase === 'seating';
  const until = when(panel.phaseEndsAt);
  return (
    <Screen back title={seating ? t('panel.finding') : t('panel.deciding')} map={useRideBackground(ride)} lead={seating ? (panel.round > 0 ? t('panel.again') : t('panel.findingLead')) : t('panel.decidingLead', { when: until })}>
      <Seats panel={panel} />
      <Text>{seating ? t('panel.findingUntil', { when: until }) : t('panel.sealed')}</Text>
      <SkipWait rideId={ride.id} />
      <Story ride={ride} role={role} />
      <BothSides ride={ride} role={role} />
      <DangerRow rideId={ride.id} />
    </Screen>
  );
}
