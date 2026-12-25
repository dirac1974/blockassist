import type { Href } from 'expo-router';
import { View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useNow, useReviewCases } from '@/state';
import { Icon, PressLink, radius, space, Text, useTheme, type IconName } from '@/ui';
import { donePath, problemPath } from './gate';
import { usePlaceWords } from './places';
import { driverOffer, stoppedBefore } from './rideStatus';

const HOUR = 3_600_000; // after that a ride on hold is found under My rides

/** The newest finished ride that still needs an answer from the person holding the phone, or that was just put on hold. */
export function RideWaiting({ rides }: { rides: readonly Ride[] }) {
  const t = useT('rider');
  const words = usePlaceWords();
  const now = useNow();
  const held = rides.find((r) => r.state === 'safety_hold' && r.held && now - (r.endedAt ?? r.held.at) < HOUR);
  if (held) {
    return stoppedBefore(held)
      ? <Card mine icon="close" title={t('where.stopped')} detail={t('where.stoppedDetail')} to={donePath(held.id)} />
      : <Card mine icon="money" title={t('where.held')} detail={t('where.heldDetail', { place: words(held.dropoff).name })} to={donePath(held.id)} />;
  }
  const ride = rides.find((r) => driverOffer(r) !== null) ?? rides.find((r) => r.state === 'ended' && !r.problem);
  if (!ride) return null;
  const name = ride.driver?.firstName ?? '';
  const offer = driverOffer(ride);
  return offer !== null
    ? <Card mine icon="message" title={t('where.offer', { name, amount: formatUsd(offer) })} detail={t('where.offerDetail')} to={problemPath(ride.id)} />
    : <Card mine icon="flag" title={t('where.arrived')} detail={t('where.arrivedDetail', { place: words(ride.dropoff).name, name })} to={donePath(ride.id)} />;
}

/** One link, however many cases wait. */
export function ReviewWaiting() {
  const t = useT('rider');
  const waiting = useReviewCases().some((c) => c.myVote === null && c.result === null);
  return waiting ? <Card icon="decide" title={t('where.review')} detail={t('where.reviewDetail')} to="/review" /> : null;
}

/** `mine`: marigold means it is about the person holding the phone. */
function Card({ icon, title, detail, to, mine = false }: { icon: IconName; title: string; detail: string; to: Href; mine?: boolean }) {
  const { c } = useTheme();
  const ink = mine ? 'onYou' : 'ink';
  return (
    <PressLink
      to={to}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg, borderRadius: radius.control, opacity: pressed ? 0.85 : 1,
        backgroundColor: mine ? c.you : c.panel, borderWidth: 2, borderColor: mine ? c.onYou : c.line,
      })}
    >
      <Icon name={icon} color={ink} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold" tone={ink}>{title}</Text>
        <Text variant="small" tone={mine ? 'onYou' : 'soft'}>{detail}</Text>
      </View>
      <View style={{ marginRight: -6 }}><Icon name="next" color={ink} size={24} /></View>
    </PressLink>
  );
}
