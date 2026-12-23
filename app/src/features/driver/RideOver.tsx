import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { RULES, formatUsd, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useDriverOnline, useNow, useOffer, useServices } from '@/state';
import { Button, FactRow, ListRow, Notice, Price, Screen, Text, useTheme } from '@/ui';
import { DriveMap } from './DriveMap';
import { FooterNote, useSpoken } from './parts';
import { PracticeBox } from './PracticeBox';
import { useTry } from './useTry';
import { useWhen } from './when';

interface Props { ride: Ride; onLeave: () => Promise<void> }

/** The last page of a ride. It stays until the driver goes on, also after a reload and while the next offer waits. */
export function RideOver({ ride, onLeave }: Props) {
  if (ride.state === 'cancelled') return <Cancelled ride={ride} onLeave={onLeave} />;
  if (ride.state === 'ended' || ride.state === 'settled') return <Earned ride={ride} onLeave={onLeave} />;
  return <Held ride={ride} onLeave={onLeave} />;
}

function GoOn({ onLeave, second = false }: { onLeave: Props['onLeave']; second?: boolean }) {
  const t = useT('driver');
  const { driver } = useServices();
  const online = useDriverOnline();
  const offer = useOffer();
  const { busy, error, run } = useTry();
  const leave = (stayOnline: boolean) => void run(async () => {
    if (online !== stayOnline) await driver.setOnline(stayOnline);
    await onLeave();
  });
  return (
    <>
      <FooterNote error={error} />
      <Button kind={second ? 'secondary' : 'primary'} label={offer ? t('done.see') : t('done.goOn')} loading={busy} onPress={() => leave(true)} />
      <Button kind={second ? 'quiet' : 'secondary'} label={t('done.stop')} onPress={() => leave(false)} />
    </>
  );
}

function NextOffer() {
  const t = useT('driver');
  const offer = useOffer();
  return offer ? <Notice live title={t('done.waiting')}>{t('done.waitingBody', { amount: formatUsd(offer.ride.quote.totalCents) })}</Notice> : null;
}

function FromTo({ ride }: { ride: Ride }) {
  const t = useT('driver');
  return (
    <View>
      <FactRow label={t('done.from')} value={ride.pickup.name} />
      <FactRow label={t('done.to')} value={ride.dropoff.name} />
    </View>
  );
}

function useOverMap(ride: Ride) {
  const { wide } = useTheme();
  return wide ? <DriveMap ride={ride} label={`${ride.pickup.name}, ${ride.dropoff.name}`} /> : undefined;
}

function Earned({ ride, onLeave }: Props) {
  const t = useT('driver');
  const when = useWhen();
  const now = useNow();
  const { practice } = useServices();
  const name = ride.rider.firstName;
  const cents = ride.settlement?.driverCents ?? ride.quote.totalCents;
  const map = useOverMap(ride);
  useSpoken(`${t('done.title')} ${formatUsd(cents)}`);
  const status = !ride.settlement ? t('done.later', { when: when(ride.stateDeadlineAt!, now), name })
    : ride.settlement.how === 'all_good' ? t('done.now', { name })
      : ride.settlement.how === 'auto' ? t('done.nowAuto') : cents === 0 ? t('done.nowNothing', { name }) : t('done.nowSettled');
  return (
    <Screen title={t('done.title')} map={map} footer={<GoOn onLeave={onLeave} />}>
      <Price variant="hero" cents={cents} />
      <Text variant="lead" role="status" aria-live="polite">{status}</Text>
      <NextOffer />
      <FromTo ride={ride} />
      {ride.state === 'ended' ? (
        <ListRow icon="flag" title={t('done.report')} detail={t('done.reportDetail')} to={{ pathname: '/problem/[id]', params: { id: ride.id } }} />
      ) : null}
      {practice && ride.state === 'ended' ? (
        <PracticeBox>
          <Text variant="small">{t('practice.payout')}</Text>
          <Button kind="quiet" icon="skip" label={t('practice.skipPayout')} onPress={() => practice.skipToNextDeadline(ride.id)} />
        </PracticeBox>
      ) : null}
    </Screen>
  );
}

function Held({ ride, onLeave }: Props) {
  const t = useT('driver');
  const router = useRouter();
  const name = ride.rider.firstName;
  const amount = formatUsd(ride.quote.totalCents);
  const map = useOverMap(ride);
  const unsafe = ride.state === 'safety_hold';
  const theirs = ride.problem?.reportedBy === 'rider';
  const title = unsafe ? t('held.safetyTitle') : theirs ? t('held.title', { name }) : t('held.titleMine');
  useSpoken(title);
  return (
    <Screen
      title={title}
      map={map}
      footer={(
        <>
          {unsafe ? null : (
            <Button label={theirs && ride.state === 'agreeing' ? t('held.answer', { name }) : t('held.see')} onPress={() => router.push({ pathname: '/problem/[id]', params: { id: ride.id } })} />
          )}
          <GoOn onLeave={onLeave} second={!unsafe} />
        </>
      )}
    >
      <Text variant="lead">{unsafe ? t('held.safetyBody', { amount }) : t('held.body', { amount })}</Text>
      <NextOffer />
      <FromTo ride={ride} />
    </Screen>
  );
}

function Cancelled({ ride, onLeave }: Props) {
  const t = useT('driver');
  const name = ride.rider.firstName;
  const map = useOverMap(ride);
  const locked = ride.pinAttempts >= RULES.start.maxPinAttempts;
  const left = ride.arrivedAt !== null;
  const [title, body] = ride.cancelledBy === 'rider' ? [t('cancelled.byRider', { name }), t(locked ? 'cancelled.lockedBody' : 'cancelled.byRiderBody')]
    : ride.cancelledBy === 'clock' ? [t('cancelled.byClock'), t('cancelled.byClockBody', { name })]
      : left ? [t('cancelled.left'), t('cancelled.leftBody', { name })] : [t('cancelled.byMe'), t('cancelled.byMeBody', { name })];
  useSpoken(title);
  return (
    <Screen title={title} map={map} footer={<GoOn onLeave={onLeave} />}>
      <Text variant="lead">{body}</Text>
      {ride.cancelledBy === 'rider' ? <Text>{t('cancelled.nothing')}</Text> : null}
      <NextOffer />
      <FromTo ride={ride} />
    </Screen>
  );
}
