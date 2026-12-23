import { Redirect, useRouter, type Href } from 'expo-router';
import { formatUsd, type Ride } from '@blockassist/core';
import { clock, daysFrom, longDay, useLanguage, useT } from '@/i18n';
import { useMe, useMyRides, useNow } from '@/state';
import { Button, EmptyState, List, ListRow, Screen, Section } from '@/ui';
import { donePath, livePath, problemPath, receiptPath } from './gate';
import { usePlaceWords } from './places';
import { GOING_ON, useRideStatus } from './rideStatus';

function pathFor({ id, state }: Ride): Href {
  if (GOING_ON.includes(state)) return livePath(id);
  if (state === 'ended') return donePath(id);
  if (state === 'agreeing' || state === 'panel' || state === 'safety_hold') return problemPath(id);
  return receiptPath(id);
}

export default function MyRides() {
  const t = useT('rider');
  const common = useT('common');
  const { lang } = useLanguage();
  const router = useRouter();
  const words = usePlaceWords();
  const status = useRideStatus();
  const me = useMe();
  const rides = useMyRides('rider');
  const now = useNow();
  if (!me?.onboarded) return <Redirect href="/welcome" />;

  if (rides.length === 0) {
    return (
      <Screen title={t('rides.title')}>
        <EmptyState title={t('rides.empty')} body={t('rides.emptyHelp')} action={<Button label={t('rides.book')} onPress={() => router.navigate('/ride')} />} />
      </Screen>
    );
  }

  const days: { away: number; rides: Ride[] }[] = [];
  for (const ride of rides) {
    const away = daysFrom(ride.bookedAt, now);
    const last = days.at(-1);
    if (last?.away === away) last.rides.push(ride);
    else days.push({ away, rides: [ride] });
  }
  const dayName = (away: number, ms: number) => (away === 0 ? common('time.today') : away === -1 ? common('time.yesterday') : capital(longDay(ms, lang)));
  return (
    <Screen title={t('rides.title')}>
      {days.map(({ away, rides: list }) => (
        <Section key={away} title={dayName(away, list[0]!.bookedAt)}>
          <List>
            {list.map((ride) => (
              <ListRow
                key={ride.id} title={words(ride.dropoff).name} detail={t('rides.row', { time: clock(ride.bookedAt, lang), status: status(ride) })}
                value={ride.state === 'cancelled' ? undefined : formatUsd(ride.quote.totalCents)} onPress={() => router.push(pathFor(ride))}
              />
            ))}
          </List>
        </Section>
      ))}
    </Screen>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1); // Spanish writes days in lower case
