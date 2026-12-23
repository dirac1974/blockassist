import { useState } from 'react';
import { RULES, type Ride } from '@blockassist/core';
import { useLanguage, useT } from '@/i18n';
import { useNow, useRiderSays, useServices } from '@/state';
import { Busy, Button, ConfirmDialog, MatchSign, PinPad, Screen, Text, useTheme } from '@/ui';
import { DriveMap } from './DriveMap';
import { FooterNote, NeedsList, useSpoken } from './parts';
import { PracticeBox, RiderSpeech } from './PracticeBox';
import { useTry, type Try } from './useTry';
import { atTime } from './when';

/** First the word, so the right people meet. Then the number, which starts the ride. */
export function AtPickup({ ride }: { ride: Ride }) {
  const t = useT('driver');
  const [typing, setTyping] = useState(false);
  const [asking, setAsking] = useState(false);
  const { network } = useServices();
  const leaving = useTry();
  const name = ride.rider.firstName;
  const shared = { ride, leaving, onLeave: () => setAsking(true) };
  return (
    <>
      {ride.pinAttempts >= RULES.start.maxPinAttempts ? <Locked {...shared} />
        : typing ? <TypeNumber ride={ride} onBack={() => setTyping(false)} />
          : <ShowWord {...shared} onHere={() => setTyping(true)} />}
      <ConfirmDialog
        open={asking} danger title={t('pickup.leaveTitle', { name })} body={t('pickup.leaveBody', { name })}
        confirmLabel={t('pickup.leaveYes')} cancelLabel={t('pickup.leaveNo')} onClose={() => setAsking(false)}
        onConfirm={() => { setAsking(false); void leaving.run(() => network.act(ride.id, { type: 'cancel', by: 'driver' })); }}
      />
    </>
  );
}

interface StepProps { ride: Ride; leaving: Try; onLeave: () => void }

/** Beside the panel only: on a phone the word and the number need the whole page. */
function usePickupMap(ride: Ride) {
  const t = useT('driver');
  const { wide } = useTheme();
  return wide ? <DriveMap ride={ride} label={t('way.mapThere', { place: ride.pickup.name })} /> : undefined;
}

const mayLeaveAt = (ride: Ride): number => ride.arrivedAt! + RULES.clocks.driverMayLeaveAfter * 1000;
const useMayLeave = (ride: Ride): boolean => useNow() >= mayLeaveAt(ride);

function ShowWord({ ride, leaving, onLeave, onHere }: StepProps & { onHere: () => void }) {
  const t = useT('driver');
  const name = ride.rider.firstName;
  const title = t('pickup.title', { name });
  const map = usePickupMap(ride);
  const mayLeave = useMayLeave(ride);
  useSpoken(title);
  return (
    <Screen
      title={title}
      map={map}
      footer={(
        <>
          <FooterNote error={leaving.error} />
          <Button label={t('pickup.isHere', { name })} onPress={onHere} />
          {mayLeave ? <Button kind="secondary" label={t('pickup.leave')} loading={leaving.busy} onPress={onLeave} /> : null}
        </>
      )}
    >
      <MatchSign word={ride.signWord ?? ''} flipId={`driver-${ride.id}`} label={t('pickup.sign', { word: ride.signWord ?? '' })} />
      <Text variant="lead">{t('pickup.check', { name, plate: ride.driver?.car.plate ?? '' })}</Text>
      <NeedsList needs={ride.needs} />
      <LeaveRule ride={ride} text="pickup.leaveAt" />
    </Screen>
  );
}

function LeaveRule({ ride, text }: { ride: Ride; text: 'pickup.leaveAt' | 'locked.leaveAt' }) {
  const t = useT('driver');
  const { lang } = useLanguage();
  const { practice, network } = useServices();
  const mayLeave = useMayLeave(ride);
  // A skip stops at the first thing that happens. Early on, that is only the rider finding the number.
  const skip = () => {
    for (let i = 0; i < 3 && network.ride(ride.id)?.state === 'arrived' && practice!.now() < mayLeaveAt(ride); i++) practice!.skipToNextDeadline(ride.id);
  };
  return (
    <>
      <Text role="status" aria-live="polite">{mayLeave ? t('pickup.mayLeave') : t(text, { time: atTime(mayLeaveAt(ride), lang) })}</Text>
      {practice && !mayLeave ? (
        <PracticeBox>
          <Text variant="small">{t('practice.wait')}</Text>
          <Button kind="quiet" icon="skip" label={t('practice.skipWait')} onPress={skip} />
        </PracticeBox>
      ) : null}
    </>
  );
}

function TypeNumber({ ride, onBack }: { ride: Ride; onBack: () => void }) {
  const t = useT('driver');
  const { driver, practice } = useServices();
  const says = useRiderSays(ride.id);
  const [digits, setDigits] = useState('');
  const { busy, error, run } = useTry();
  const name = ride.rider.firstName;
  const map = usePickupMap(ride);
  const left = RULES.start.maxPinAttempts - ride.pinAttempts;
  const submit = (pin: string) => void run(() => driver.tryPin(ride.id, pin)).then(() => setDigits(''));
  return (
    <Screen title={t('pin.title')} map={map}>
      {practice ? <RiderSpeech name={name} photo={ride.rider.photo ?? ride.rider.id} digits={says} /> : <Text variant="lead">{t('pin.lead', { name })}</Text>}
      <PinPad
        value={digits} onChange={setDigits} onComplete={submit} disabled={busy}
        error={error ?? (ride.pinAttempts > 0 ? t('pin.wrong', { count: left }) : null)}
      />
      <Button kind="quiet" label={t('pin.back')} onPress={onBack} />
    </Screen>
  );
}

function Locked({ ride, leaving, onLeave }: StepProps) {
  const t = useT('driver');
  const name = ride.rider.firstName;
  const map = usePickupMap(ride);
  const mayLeave = useMayLeave(ride);
  useSpoken(t('locked.title'));
  return (
    <Screen
      title={t('locked.title')}
      map={map}
      footer={mayLeave ? <><FooterNote error={leaving.error} /><Button label={t('locked.leave')} loading={leaving.busy} onPress={onLeave} /></> : undefined}
    >
      <Text variant="lead">{t('locked.why')}</Text>
      <Text>{t('locked.next', { name })}</Text>
      <Busy label={t('locked.waiting', { name })} />
      <LeaveRule ride={ride} text="locked.leaveAt" />
    </Screen>
  );
}
