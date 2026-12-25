import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { RULES, formatUsd, type Ride } from '@blockassist/core';
import { miles, useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useDriverOnline, useNow, useOffer, useServices } from '@/state';
import { Button, FactRow, ListRow, Notice, PracticeBox, Price, Screen, Text, useTheme } from '@/ui';
import { PAID_AFTER_DAYS } from '../payout';
import { areaOf } from './areas';
import { FooterNote, useMapPadding, useSpoken } from './parts';
import { useTry } from './useTry';
import { useWhen } from './when';

interface Props { ride: Ride; onLeave: () => Promise<void> }

/**
 * The last page of a ride. It stays until the driver goes on, also after a reload and while the next offer waits.
 * The phone has already forgotten the rider and both places (adapters/sim/forget.ts), so there is nobody to name here.
 */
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

function AreaAndMiles({ ride }: { ride: Ride }) {
  const t = useT('driver');
  const common = useT('common');
  return (
    <View>
      <FactRow label={t('done.area')} value={t(areaOf(ride.pickup.at).key)} />
      <FactRow label={t('done.distance')} value={common('distance.miles', { count: miles(ride.route.meters) })} />
    </View>
  );
}

/** Wide windows always have a map on this tab. After a ride it shows the town and nothing of the ride. */
function useOverMap() {
  const t = useT('driver');
  const padding = useMapPadding();
  return useTheme().wide ? <RideMap accessibilityLabel={t('waiting.map')} padding={padding} /> : undefined;
}

function Earned({ ride, onLeave }: Props) {
  const t = useT('driver');
  const when = useWhen('when.onDay');
  const now = useNow();
  const { practice } = useServices();
  const cents = ride.settlement?.driverCents ?? ride.quote.totalCents;
  const map = useOverMap();
  useSpoken(`${t('done.title')} ${formatUsd(cents)}`);
  const status = !ride.settlement ? t('done.later', { when: when(ride.stateDeadlineAt!, now) })
    : ride.settlement.how === 'all_good' ? t('done.now')
      : ride.settlement.how === 'auto' ? t('done.nowAuto') : cents === 0 ? t('done.nowNothing') : t('done.nowSettled');
  return (
    <Screen title={t('done.title')} map={map} footer={<GoOn onLeave={onLeave} />}>
      <Price variant="hero" cents={cents} />
      <Text variant="lead" role="status" aria-live="polite">{status}</Text>
      <NextOffer />
      <AreaAndMiles ride={ride} />
      {ride.state === 'ended' ? (
        <ListRow icon="flag" title={t('done.report')} detail={t('done.reportDetail')} to={{ pathname: '/problem/[id]', params: { id: ride.id } }} />
      ) : null}
      {practice && ride.state === 'ended' ? (
        <PracticeBox onSkip={() => practice.skipToNextDeadline(ride.id)}>{t('practice.payout', { count: PAID_AFTER_DAYS })}</PracticeBox>
      ) : null}
    </Screen>
  );
}

function Held({ ride, onLeave }: Props) {
  const t = useT('driver');
  const problem = useT('problem');
  const router = useRouter();
  const amount = formatUsd(ride.quote.totalCents);
  const map = useOverMap();
  const unsafe = ride.state === 'safety_hold';
  const theirs = ride.problem?.reportedBy === 'rider';
  const stopped = unsafe && ride.startedAt === null;
  const title = stopped ? t('held.stoppedTitle') : unsafe ? problem('hold.title') : theirs ? t('held.title') : t('held.titleMine');
  useSpoken(title);
  return (
    <Screen
      title={title}
      map={map}
      footer={(
        <>
          {unsafe ? null : (
            <Button label={theirs && ride.state === 'agreeing' ? t('held.answer') : t('held.see')} onPress={() => router.push({ pathname: '/problem/[id]', params: { id: ride.id } })} />
          )}
          <GoOn onLeave={onLeave} second={!unsafe} />
        </>
      )}
    >
      {stopped ? <Text variant="lead">{t('held.stoppedBody')}</Text> : null}
      <Text variant={stopped ? 'body' : 'lead'}>{unsafe ? problem(ride.held?.by === 'driver' ? 'hold.mine' : 'hold.body', { amount }) : t('held.body', { amount })}</Text>
      <NextOffer />
      <AreaAndMiles ride={ride} />
    </Screen>
  );
}

function Cancelled({ ride, onLeave }: Props) {
  const t = useT('driver');
  const map = useOverMap();
  const locked = ride.pinAttempts >= RULES.start.maxPinAttempts;
  const left = ride.arrivedAt !== null;
  const [title, body] = ride.cancelledBy === 'rider' ? [t('cancelled.byRider'), t(locked ? 'cancelled.lockedBody' : 'cancelled.byRiderBody')]
    : ride.cancelledBy === 'clock' ? [t('cancelled.byClock'), t('cancelled.byClockBody')]
      : left ? [t('cancelled.left'), t('cancelled.leftBody')] : [t('cancelled.byMe'), t('cancelled.byMeBody')];
  useSpoken(title);
  return (
    <Screen title={title} map={map} footer={<GoOn onLeave={onLeave} />}>
      <Text variant="lead">{body}</Text>
      {ride.cancelledBy === 'rider' ? <Text>{t('cancelled.nothing')}</Text> : null}
      <NextOffer />
      <AreaAndMiles ride={ride} />
    </Screen>
  );
}
