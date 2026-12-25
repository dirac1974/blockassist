import { useRouter } from 'expo-router';
import { availableActions, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { useNow } from '@/state';
import { Button, Notice, Screen, Text } from '@/ui';
import { BothSides } from './BothSides';
import { DangerRow } from './DangerRow';
import { nameOf, otherSide } from './sides';
import { SkipWait } from './SkipWait';
import { useRideBackground } from './useRideBackground';
import { useWhen } from './when';

/** A lost item, or something one side only wanted known. Words go back and forth once; the payment does not wait. */
export function NotePage({ ride, role, onMoney }: { ride: Ride; role: Role; onMoney: () => void }) {
  const router = useRouter();
  const t = useT('problem');
  const when = useWhen('when.onDay');
  const now = useNow();
  const { kind, reportedBy, statement } = ride.problem!;
  const name = nameOf(ride, otherSide(role), t);
  const mine = reportedBy === role;
  const open = ride.state === 'ended';
  const answered = statement[otherSide(role)] !== null;
  const mayAsk = availableActions(ride, role, now).includes('report');
  const paid = when(ride.stateDeadlineAt ?? 0);
  return (
    <Screen
      back
      title={mine ? t('note.sent', { name }) : t('note.got', { name })}
      map={useRideBackground(ride, role)}
      lead={t('note.about', { kind: t(`kind.${kind}`) })}
      footer={(
        <>
          <Button label={t('result.done')} onPress={() => router.replace('/')} />
          {mayAsk ? <Button kind="secondary" label={role === 'rider' ? t('note.moneyRider') : t('note.moneyDriver')} onPress={onMoney} /> : null}
        </>
      )}
    >
      {mine && open ? <Notice title={answered ? t('note.answered', { name }) : t('note.waiting', { name })} /> : null}
      {mine && open && !answered ? <SkipWait rideId={ride.id} /> : null}
      <BothSides ride={ride} role={role} />
      <Text>{!open ? t('note.closed') : role === 'rider' ? t('note.paidRider', { name, when: paid }) : t('note.paidDriver', { when: paid })}</Text>
      {open ? <DangerRow rideId={ride.id} /> : null}
    </Screen>
  );
}
