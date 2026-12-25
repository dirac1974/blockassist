import { useState } from 'react';
import { View } from 'react-native';
import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { useRideTitle } from '@/features/driver/rideTitle';
import { isErased, underWay } from '@/features/driver/underWay';
import { PAID_AFTER_DAYS } from '@/features/payout';
import { NotesRow } from '@/features/problem/NotesRow';
import { useMe, useMyRides, useNow, useServices } from '@/state';
import { Button, List, ListRow, Notice, Screen, Section, Text, TextField, size, space, useTheme } from '@/ui';
import { isWeb } from '@/ui/theme';
import { EMERGENCY, openPhoneApp, smsUrl } from './phoneApps';
import { linesFor } from './linesFor';
import { justOver, stillGoing } from './rideNow';
import { inWords } from './savedPlaces';
import { carFacts, tellThem } from './tellThem';
import { Steps } from './Steps';

// A problem can be reported from the moment a driver is on the way until the fare is settled.
const OPEN: Ride['state'][] = ['on_the_way', 'arrived', 'in_trip', 'ended', 'agreeing', 'panel'];

export default function Help() {
  const t = useT('account');
  const { network } = useServices();
  const { practice } = network.capabilities();
  const [called, setCalled] = useState(false);
  const now = useRideNow();
  const over = useJustOver();
  const tell = now ? (now.driving ? null : tellThem(now.ride, t)) : over && carFacts(over, t);
  return (
    <Screen back help={false} title={t('help.title')}>
      <View style={{ gap: space.md }}>
        <Button kind="danger" icon="phone" label={t('help.call')} onPress={() => { setCalled(true); openPhoneApp(EMERGENCY); }} testID="call-911" />
        {tell ? <Text variant="bodyBold">{tell}</Text> : null}
        {now && !now.driving && now.ride.state === 'in_trip' ? <Text>{t('help.getOut')}</Text> : null}
        {!now && tell ? <Text>{t('help.stillIn')}</Text> : null}
        <Text variant="small">{t('help.callNote')}</Text>
        {practice ? <Text variant="smallBold">{t('help.nobody')}</Text> : null}
        {called ? <Notice live title={t('help.callDone')} /> : null}
      </View>
      <TextPeople practice={practice} />
      <Problems />
      <List><NotesRow /></List>
      <HowItWorks />
      <Privacy />
    </Screen>
  );
}

function useNewest(role: Role): Ride | null {
  const [newest] = useMyRides(role);
  return newest && stillGoing(newest) ? newest : null;
}

/** The ride going on, on the side this person is using now; if there is none, on the other side. */
function useRideNow(): { ride: Ride; driving: boolean } | null {
  const [riding, driving] = [useNewest('rider'), useNewest('driver')];
  const driverFirst = useMe()?.mode === 'driver';
  const pick = (ride: Ride | null, isDriving: boolean) => (ride ? { ride, driving: isDriving } : null);
  return driverFirst ? pick(driving, true) ?? pick(riding, false) : pick(riding, false) ?? pick(driving, true);
}

/** The ride this person took last, if the app says that it has just ended and nothing else is going on. */
function useJustOver(): Ride | null {
  const [newest] = useMyRides('rider');
  const now = useNow();
  const going = useRideNow() !== null;
  return newest && !going && justOver(newest, now) ? newest : null;
}

/** Plain facts only. A driver's message never says where the rider is going. */
function useRideMessage(practice: boolean): string {
  const t = useT('account');
  const car = useT('common');
  const now = useRideNow();
  const over = useJustOver();
  const mine = useMe()?.car?.summary;
  const facts = () => {
    if (now?.driving) return [t('message.driving', { car: mine ?? '' })];
    const ride = now?.ride ?? over;
    if (!ride) return [t('message.none')];
    const { dropoff, driver } = ride;
    const place = dropoff.kind === 'home' ? inWords(dropoff, t).name : [dropoff.name, dropoff.detail].filter(Boolean).join(', ');
    const words = [t(!now ? 'message.over' : ride.state === 'in_trip' ? 'message.ride' : 'message.waiting', { place })];
    if (driver) words.push(t('message.driver', { name: driver.firstName, car: car('car.describe', { color: driver.car.colorName, make: driver.car.make, model: driver.car.model, plate: driver.car.plate }) }));
    return words;
  };
  return [...(practice ? [t('message.practice')] : []), ...facts()].join(' ');
}

function TextPeople({ practice }: { practice: boolean }) {
  const t = useT('account');
  const me = useMe();
  const { width, webScale } = useTheme();
  const suggested = useRideMessage(practice);
  const [edited, setEdited] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  const message = edited ?? suggested;
  // Newer browsers grow a text box with its words (ui/webStyles.ts). For the others, count the lines: a cut-off message cannot be checked before sending.
  const lines = linesFor(message, (Math.min(width, size.dock) - 90) / (11.5 * webScale)) + 1;
  const send = (phone: string | null) => { setOpened(true); openPhoneApp(smsUrl(phone, message)); };
  return (
    <Section title={t('help.text')}>
      <Text variant="small">{[t('help.textNote'), practice ? t('help.practiceNote') : null].filter(Boolean).join(' ')}</Text>
      {me?.people.map((person) => <Button key={person.phone} kind="secondary" icon="message" label={t('help.textTo', { name: person.name })} onPress={() => send(person.phone)} />)}
      {me?.people.length ? null : (
        <>
          <Button kind="secondary" icon="message" label={t('help.textAnyone')} onPress={() => send(null)} />
          <Text variant="small">{t('help.textAnyoneNote')}</Text>
          {me?.onboarded ? <ListRow icon="people" title={t('help.addPeople')} detail={t('help.addPeopleDetail')} to="/me/people?add=1" /> : null}
        </>
      )}
      {opened ? <Notice live title={t('help.textDone')} /> : null}
      <TextField label={t('help.message')} multiline numberOfLines={isWeb ? lines : undefined} value={message} onChangeText={setEdited} maxLength={400} testID="help-message" />
    </Section>
  );
}

function Problems() {
  const t = useT('account');
  const driving = useMe()?.mode === 'driver';
  const rides = useMyRides(driving ? 'driver' : 'rider');
  const open = rides.find((ride) => OPEN.includes(ride.state));
  const drove = useRideTitle();
  return (
    <Section title={t('help.problem')}>
      {rides.length === 0 ? <Text>{t('help.problemNone')}</Text> : (
        <List>
          {open ? (
            <ListRow
              icon="flag" title={driving && (!underWay(open) || isErased(open)) ? drove(open) : t(driving ? 'help.problemDrive' : 'help.problemRide', { place: inWords(open.dropoff, t).name })} detail={t('help.problemRideDetail')}
              to={{ pathname: '/problem/[id]', params: { id: open.id } }}
            />
          ) : null}
          <ListRow icon="list" title={t('help.problemOther')} detail={t('help.problemOtherDetail')} to={driving ? '/drive/earnings' : '/rides'} />
        </List>
      )}
    </Section>
  );
}

function HowItWorks() {
  const t = useT('account');
  const driving = useMe()?.mode === 'driver';
  const steps = driving
    ? ([1, 2, 3, 4] as const).map((n) => ({ title: t(`help.drive${n}`), detail: t(`help.drive${n}Detail`, { count: PAID_AFTER_DAYS }) }))
    : ([1, 2, 3, 4, 5] as const).map((n) => ({ title: t(`help.how${n}`), detail: t(`help.how${n}Detail`, { count: PAID_AFTER_DAYS }) }));
  return <Section title={t('help.how')} gap={space.lg}><Steps steps={steps} /></Section>;
}

function Privacy() {
  const t = useT('account');
  return (
    <Section title={t('privacy.title')}>
      <Text>{t('privacy.phone')}</Text>
      <Text>{t('privacy.outside')}</Text>
      <List>
        {(['map', 'search', 'route'] as const).map((what) => (
          <ListRow key={what} icon={what === 'map' ? 'pin' : what === 'search' ? 'search' : 'navigate'} title={t(`privacy.${what}`)} detail={t(`privacy.${what}Detail`)} />
        ))}
      </List>
    </Section>
  );
}
