import { useRouter, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useReviewCases } from '@/state';
import { Icon, radius, space, Text, useTheme, type IconName } from '@/ui';
import { donePath, problemPath } from './gate';
import { usePlaceWords } from './places';
import { driverOffer } from './rideStatus';

/** The newest finished ride that still needs an answer from the person holding the phone. */
export function RideWaiting({ rides }: { rides: readonly Ride[] }) {
  const t = useT('rider');
  const words = usePlaceWords();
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
  const router = useRouter();
  const ink = mine ? 'onYou' : 'ink';
  return (
    <Pressable
      role="link"
      onPress={() => router.push(to)}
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
    </Pressable>
  );
}
