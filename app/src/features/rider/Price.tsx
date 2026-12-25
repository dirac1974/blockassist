import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { RULES, formatUsd, type Needs, type Place } from '@blockassist/core';
import { minutes, useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { RideError } from '@/ports';
import { AddMoney } from '@/features/account/AddMoney';
import { SaveFailedNotice, useSave } from '@/features/account/saving';
import { useExplain, useMe, useMoney, useNeighborsCanDecide, useServices, type Explained } from '@/state';
import { Button, Busy, FactRow, List, ListRow, Notice, Price as Amount, Screen, Text, useTheme } from '@/ui';
import { choosePickup, clearDraft, priced, useDraft, type Quoted } from './draft';
import { Failure } from './Failure';
import { useElsewhere } from './gate';
import { useMapProps, useMapRoom } from './mapProps';
import { NeedsSheet, useNeedsWords } from './NeedsSheet';
import { usePlaceWords } from './places';
import { PriceLines } from './PriceLines';
import { TripEnds } from './TripEnds';

const NONE: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };
const LOW = 680;
const LOOK = 1200; // ms: a double tap must not accept a price or a time that has only just appeared
const codeOf = (error: unknown): string => (error instanceof RideError ? error.code : 'unknown');

export default function Price() {
  const draft = useDraft();
  const elsewhere = useElsewhere();
  if (elsewhere) return <Redirect href={elsewhere} />;
  if (!draft) return <Screen back />;
  if (!draft.to) return <Redirect href="/ride" />;
  if (!draft.from) return <Redirect href="/ride/pickup" />;
  return <PriceOf to={draft.to} from={draft.from} quoted={draft.quoted} />;
}

function PriceOf({ to, from, quoted }: { to: Place; from: Place; quoted: Quoted | null }) {
  const t = useT('rider');
  const common = useT('common');
  const router = useRouter();
  const { network, account, practice } = useServices();
  const { free } = useMoney();
  const needs = useMe()?.needs ?? NONE;
  const neighbors = useNeighborsCanDecide();
  const saving = useSave();
  const words = usePlaceWords();
  const needsWords = useNeedsWords();
  const map = useMapProps();
  const { wide, height } = useTheme();
  const roomy = useMapRoom() && (wide || height >= LOW); // the price must be in sight without scrolling
  const explain = useExplain();
  const [trouble, setTrouble] = useState<string | null>(null); // why there is no price
  const [why, setWhy] = useState<Explained | null>(null); // the same, or why it was not booked, if the test program on this computer is the reason
  const [tries, setTries] = useState(0);
  const [notBooked, setNotBooked] = useState<'gone' | 'later' | 'failed' | null>(null);
  const [booking, setBooking] = useState(false);
  const changedAt = useRef(0);
  const [open, setOpen] = useState<'needs' | 'how' | 'money' | null>(null);

  const missing = quoted === null;
  useEffect(() => {
    if (!missing) return;
    let current = true;
    network.quote(from, to, needs).then((q) => { if (current) priced(q); }, (error) => {
      if (!current) return;
      setWhy(explain(error));
      setTrouble(codeOf(error));
    });
    return () => { current = false; };
    // Needs never change the price, so changing them asks for no new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, from, to, missing, tries]);

  // Other needs can mean another driver, who is nearer or farther. The time on the page is what will be promised.
  const quoteId = quoted?.quote.id;
  const wanted = JSON.stringify(needs);
  useEffect(() => {
    if (!quoteId) return;
    let current = true;
    network.pickupFor(quoteId, needs).then(
      ({ pickupMinutes: next }) => { if (current && next !== quoted?.pickupMinutes) priced({ ...quoted!, pickupMinutes: next }); },
      () => {}, // `book` asks again. Not a new price here: it could come up under a finger that is about to accept the old one
    );
    return () => { current = false; };
    // `wanted` stands for the needs, and everything else about a price stays as it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, quoteId, wanted]);
  const ask = () => { setTrouble(null); setTries((n) => n + 1); };

  const book = async () => {
    if (!quoted || booking || Date.now() - changedAt.current < LOOK) return;
    setBooking(true);
    setNotBooked(null);
    try {
      await network.book({ pickup: from, dropoff: to, needs, quoteId: quoted.quote.id, pickupMinutes: quoted.pickupMinutes });
      clearDraft(); // the ride has started, and this page gives way to it
    } catch (error) {
      let code = codeOf(error);
      setWhy(explain(error));
      if (code === 'pickup_changed') {
        await network.pickupFor(quoted.quote.id, needs).then((next) => priced({ ...quoted, ...next }), (e) => { code = codeOf(e); });
      }
      changedAt.current = Date.now();
      setBooking(false);
      setNotBooked(code === 'price_gone' ? 'gone' : code === 'pickup_changed' ? 'later' : 'failed');
      if (code === 'price_gone') priced(null);
    }
  };

  const place = words(to).name;
  const title = to.kind === 'home' ? t('price.titleHome') : t('price.title', { place });
  const otherPickup = () => { choosePickup(); router.dismissTo('/ride/pickup'); };
  const otherPlace = () => router.dismissTo('/ride');
  const ends = <TripEnds from={from} to={to} onFrom={otherPickup} onTo={otherPlace} />;
  const tripMap = roomy ? (
    <RideMap {...map} pickup={from} dropoff={words(to)} route={quoted?.route.points} accessibilityLabel={t('map.trip', { from: words(from).name, to: place })} />
  ) : undefined;

  if (trouble) {
    const known = trouble === 'too_close' ? 'close' : trouble === 'outside_area' ? 'outside' : null;
    return (
      <Screen
        key="trouble" back title={known ? t(`price.${known}`) : t('price.failed')} map={tripMap}
        footer={known ? (
          <>
            <Button label={t('price.otherPickup')} onPress={otherPickup} />
            <Button kind="secondary" label={t('price.otherPlace')} onPress={otherPlace} />
          </>
        ) : <Button label={common('action.tryAgain')} icon="refresh" onPress={ask} />}
      >
        <Text>{known === 'close' ? t('price.closeHelp', { place }) : known === 'outside' ? t('price.outsideHelp') : why?.body ?? t('price.failedHelp')}</Text>
      </Screen>
    );
  }
  if (!quoted) {
    return <Screen key="price" back title={title} map={tripMap}>{ends}<Busy label={t('price.loading')} /></Screen>;
  }

  const { quote, pickupMinutes } = quoted;
  const about = (count: number) => t('price.about', { time: common('time.minutes', { count }) });
  const chosen = needsWords(needs);
  const short = quote.totalCents - free;
  return (
    <>
      <Screen key="price" back title={title} map={tripMap} footer={(
          <>
            {notBooked === 'failed' ? <Failure title={why?.title ?? t('price.notBooked')} help={why?.body ?? t('price.notBookedHelp')} onClose={() => setNotBooked(null)} /> : null}
            {short > 0 && practice ? <Button label={t('price.addMoney')} icon="plus" onPress={() => setOpen('money')} /> : (
              <>
                {neighbors ? null : <Text variant="smallBold">{t('price.ruleInstead')}</Text>}
                <Button label={t('price.book')} loading={booking} onPress={() => void book()} />
              </>
            )}
          </>
        )}
      >
        {short > 0 ? <Notice live kind="warn" title={t('price.short', { amount: formatUsd(short) })}>{t('price.shortHelp', { price: formatUsd(quote.totalCents), free: formatUsd(free) })}</Notice> : null}
        {notBooked === 'gone' ? <Notice live kind="warn" title={t('price.again')}>{t('price.againHelp')}</Notice> : null}
        {notBooked === 'later' ? <Notice live kind="warn" title={t('price.otherTime', { time: common('time.minutes', { count: pickupMinutes }) })}>{t('price.otherTimeHelp')}</Notice> : null}
        {neighbors ? ends : null}
        <View>
          <Amount variant="hero" cents={quote.totalCents} />
          <Text variant="bodyBold">{t('price.fixed')}</Text>
          <Text>{t('price.held')}</Text>
        </View>
        {neighbors ? null : ends /* the line above the button takes room, and the price must stay in sight */}
        {neighbors ? null : <Notice title={t('price.noNeighbors')}>{t('price.noNeighborsHelp', { days: RULES.clocks.disputeDeadline / (24 * 3600) })}</Notice>}
        <View>
          <FactRow label={t('price.reach')} value={about(pickupMinutes)} />
          <FactRow label={t('price.takes')} value={about(minutes(quote.seconds))} />
        </View>
        <List>
          <ListRow icon="wheelchair" title={chosen ?? t('price.needs')} detail={chosen ? t('price.needsYes') : t('price.needsNone')} onPress={() => setOpen('needs')} />
          <ListRow icon="money" title={t('price.how')} onPress={() => setOpen('how')} />
        </List>
      </Screen>
      <NeedsSheet open={open === 'needs'} needs={needs} onClose={() => { saving.forget(); setOpen(null); }}
        onChange={(next) => void saving.save(() => account.update({ needs: next }))} note={saving.failed ? <SaveFailedNotice /> : undefined}
      />
      {open === 'money' ? <AddMoney missing={short} onClose={() => { changedAt.current = Date.now(); setNotBooked(null); setOpen(null); }} /> : null}
      <PriceLines open={open === 'how'} quoted={quoted} onClose={() => setOpen(null)} />
    </>
  );
}
