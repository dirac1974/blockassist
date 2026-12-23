import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, RULES, type Ride } from '@blockassist/core';
import { clock, useLanguage, useT } from '@/i18n';
import type { RideNetwork } from '@/ports';
import { useNow, useRiderPin, useServices } from '@/state';
import { Busy, Button, FactRow, MatchSign, Notice, NumberPlates, Section, space, Text, useTheme } from '@/ui';
import { CarCheck, DriverRow, WordAndDriver } from './CarCheck';
import { Failure } from './Failure';
import { oneStop, useWhen } from './when';

const LATE = 120_000; // a minute or two is not worth worrying anybody

/** Whole minutes still to drive, 0 for "any moment now", null when nobody knows. */
export function useMinutesTo(car: ReturnType<RideNetwork['driverPosition']>): number | null {
  return car ? (car.etaSeconds < 45 ? 0 : Math.ceil(car.etaSeconds / 60)) : null;
}

export function Searching({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const now = useNow();
  const when = useWhen();
  return (
    <>
      <Busy label={t('live.asking')} detail={t('live.askingDetail')} />
      <FactRow label={t('live.price')} value={formatUsd(ride.quote.totalCents)} money strong />
      {ride.stateDeadlineAt ? <Text>{oneStop(t('live.nobody', { time: when(ride.stateDeadlineAt, now) }))}</Text> : null}
    </>
  );
}

export function Coming({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const { lang } = useLanguage();
  const now = useNow();
  const { short } = useTheme();
  const { driver, promisedPickupAt, signWord } = ride;
  if (!driver || !signWord) return null;
  const late = promisedPickupAt !== null && now > promisedPickupAt + LATE;
  return (
    <>
      {late ? <Notice live title={t('live.late', { name: driver.firstName })}>{oneStop(t('live.lateHelp', { time: clock(promisedPickupAt, lang) }))}</Notice> : null}
      <View style={{ gap: space.md }}>
        <MatchSign word={signWord} flipId={ride.id} height={short ? 88 : undefined} />
        <Text variant="small">{t('live.word', { name: driver.firstName })}</Text>
      </View>
      <CarCheck driver={driver} />
      <DriverRow driver={driver} />
    </>
  );
}

export function Arrived({ ride, locked }: { ride: Ride; locked: boolean }) {
  const t = useT('rider');
  const pin = useRiderPin(ride.id);
  const { short, height } = useTheme();
  const { driver, pinAttempts, signWord } = ride;
  if (!driver || !signWord) return null;
  if (locked) {
    return (
      <>
        <Notice live kind="danger" title={t('live.lockedWhy')}>{t('live.lockedHelp')}</Notice>
        <Text variant="bodyBold">{t('off.free')}</Text>
      </>
    );
  }
  return (
    <>
      <View style={{ gap: space.md }}>
        <MatchSign word={signWord} flipId={ride.id} height={height < 680 ? 72 : short ? 88 : undefined} />
        <Text variant="bodyBold">{t('live.check', { name: driver.firstName, word: signWord, plate: driver.car.plate })}</Text>
      </View>
      {pinAttempts > 0 ? (
        <Notice live kind="warn" title={t('live.again')}>{t('live.againHelp', { count: RULES.start.maxPinAttempts - pinAttempts })}</Notice>
      ) : null}
      {pin ? <Section title={short && pinAttempts > 0 ? undefined : t('live.number')}><NumberPlates digits={pin} height={short ? 80 : undefined} /></Section> : null}
      <CarCheck driver={driver} />
      <DriverRow driver={driver} />
    </>
  );
}

export function Riding({ ride, etaSeconds }: { ride: Ride; etaSeconds: number | null }) {
  const t = useT('rider');
  const { lang } = useLanguage();
  const now = useNow();
  const count = etaSeconds === null ? 0 : Math.ceil(etaSeconds / 60);
  return (
    <>
      {ride.held ? <Notice title={t('live.heldMine')}>{t('live.heldHelp')}</Notice> : null}
      <View>
        <Text>{t('live.arriveAt')}</Text>
        <Text variant="sign">{clock(now + (etaSeconds ?? 0) * 1000, lang)}</Text>
        <Text tone="soft">{count > 0 ? t('live.minutesLeft', { count }) : t('live.arriving')}</Text>
      </View>
      {ride.held && ride.driver ? <CarCheck driver={ride.driver} /> : null}
      <WordAndDriver noCar={ride.held !== null} ride={ride} words={t('live.with', { name: ride.driver?.firstName ?? '' })} />
    </>
  );
}

/** Only when the car should be there: in case the driver forgets to end the ride. */
export function EndRide({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const { network } = useServices();
  const [step, setStep] = useState<'ready' | 'busy' | 'failed'>('ready');
  const end = () => {
    setStep('busy');
    network.act(ride.id, { type: 'end', by: 'rider' }).catch(() => setStep('failed'));
  };
  return (
    <>
      {step === 'failed' ? <Failure title={t('live.endFailed')} help={t('live.endFailedHelp')} onClose={() => setStep('ready')} /> : null}
      <Button kind="secondary" label={t('live.end')} loading={step === 'busy'} onPress={end} />
    </>
  );
}
