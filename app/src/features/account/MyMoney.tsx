import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { clock, daysFrom, longDay, useLanguage, useT } from '@/i18n';
import type { MoneyLine } from '@/ports';
import { useRideTitle, useRoughDay } from '@/features/driver/rideTitle';
import { ridePath } from '@/features/rider/gate';
import { usePlaceWords } from '@/features/rider/places';
import { capital } from '@/features/rider/when';
import { useEarnings, useMe, useMoney, useMyRides, useNow, useRide, useServices } from '@/state';
import { Button, FactRow, List, ListRow, PracticeBox, Price, Screen, Section, Text, space } from '@/ui';
import { AddMoney } from './AddMoney';
import { change, onHold } from './moneyLines';
import { NewKey } from './NewKey';
import { SignInFirst } from './SignInFirst';

const FIRST = 8;

/** The only page with a balance. Earnings says what driving brought; it all arrives here. */
export default function MyMoney() {
  const t = useT('account');
  const me = useMe();
  const { practice } = useServices();
  const { free, held, lines } = useMoney();
  const { arrivingCents } = useEarnings();
  const stopped = onHold(useMyRides('rider'));
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState(FIRST);
  if (!me?.onboarded) return <SignInFirst />;
  return (
    <>
      <Screen back={{ to: '/me' }} title={t('balance.title')}>
        <NewKey />
        <Section title={t('balance.free')} gap={space.xs}><Price variant="hero" cents={free} /></Section>
        <View>
          <FactRow label={t('balance.held')} value={formatUsd(held)} money />
          {stopped > 0 ? <Text variant="small">{t('balance.onHold', { amount: formatUsd(stopped) })}</Text> : null}
          {stopped > 0 && held <= stopped ? null : <Text variant="small" tone="soft">{t(stopped > 0 ? 'balance.heldRest' : held > 0 ? 'balance.heldWhy' : 'balance.heldNone')}</Text>}
        </View>
        {me.mode === 'driver' || arrivingCents > 0 ? (
          <List><ListRow icon="car" title={t('balance.arriving')} detail={t('balance.arrivingWhy')} value={formatUsd(arrivingCents)} to="/drive/earnings" /></List>
        ) : null}
        {practice ? (
          <PracticeBox>
            <Text variant="small">{t('balance.practice')}</Text>
            <Button kind="secondary" icon="plus" label={t('balance.add')} onPress={() => setAdding(true)} />
          </PracticeBox>
        ) : null}
        <Section title={t('balance.lines')} gap={space.xs}>
          {lines.length ? (
            <>
              <Text variant="small" tone="soft">{t('balance.linesHelp')}</Text>
              <List>{lines.slice(0, shown).map((line) => <Line key={line.id} line={line} />)}</List>
            </>
          ) : <Text>{t('balance.linesNone')}</Text>}
          {lines.length > shown ? <Button kind="secondary" label={t('balance.older')} onPress={() => setShown(shown + FIRST)} /> : null}
        </Section>
        <List><ListRow icon="help" title={t('me.money')} to="/me/money" /></List>
      </Screen>
      {adding ? <AddMoney onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function Line({ line }: { line: MoneyLine }) {
  const t = useT('account');
  const common = useT('common');
  const { lang } = useLanguage();
  const words = usePlaceWords();
  const now = useNow();
  const ride = useRide(line.rideId ?? '');
  const driving = line.kind === 'fare_earned';
  const drove = useRideTitle();
  const roughly = useRoughDay();
  const title = line.kind === 'fare_paid' ? t('line.fare_paid', { name: ride?.driver?.firstName ?? t('line.driver') }) : t(`line.${line.kind}`);
  const day = daysFrom(line.at, now) === 0 ? common('time.today') : capital(longDay(line.at, lang));
  const where = ride && (driving ? drove(ride) : words(ride.dropoff).name);
  const at = driving ? roughly(line.at, now) : `${day}, ${clock(line.at, lang)}`;
  const paid = line.kind === 'fare_paid' ? t('line.fromHeld', { amount: formatUsd(line.cents) }) : null;
  const cents = change(line);
  return (
    <ListRow
      title={title} detail={[paid, where, at].filter(Boolean).join('. ')}
      value={cents === 0 ? undefined : `${cents < 0 ? '−' : '+'}${formatUsd(Math.abs(cents))}`}
      to={ride ? (driving ? drivePath(ride) : ridePath(ride)) : undefined}
    />
  );
}

/** Only drives that had a problem have a page of their own; the others are on Earnings. */
const drivePath = (ride: Ride) => (ride.problem ? { pathname: '/problem/[id]', params: { id: ride.id } } as const : '/drive/earnings');
