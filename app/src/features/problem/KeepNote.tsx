import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import type { Ride, Role } from '@blockassist/core';
import { PAID_AFTER_DAYS } from '@/features/payout';
import { useT } from '@/i18n';
import { useNotes, useServices } from '@/state';
import { Button, Notice, Section, Text } from '@/ui';
import { nameOf, otherSide } from './sides';
import { useWhen } from './when';

/** What a note does to the money: nothing. And what does change it, with who sees that. */
function useMoneyWords(ride: Ride, role: Role): string {
  const t = useT('problem');
  const when = useWhen('when.onDay');
  const rider = role === 'rider';
  const name = nameOf(ride, otherSide(role), t);
  switch (ride.state) {
    case 'agreeing': case 'panel': return t('keep.payOpen', { name });
    case 'settled': return t('keep.payOver');
    case 'cancelled': return t('keep.payNone');
    case 'ended': {
      const at = when(ride.stateDeadlineAt!);
      return rider ? `${t('keep.payEnded', { name, when: at })} ${t('keep.payKnows', { name })}` : t('keep.earnEnded', { name, when: at });
    }
    default: return rider ? `${t('keep.payRiding', { name, count: PAID_AFTER_DAYS })} ${t('keep.payKnows', { name })}` : t('keep.earnRiding', { name, count: PAID_AFTER_DAYS });
  }
}

/** Says that the note is there only until this page is left, because the phone may be watched, and only while it is there. */
export function KeepNote({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const { notes } = useServices();
  const [step, setStep] = useState<'ready' | 'busy' | 'failed' | { kept: string }>('ready');
  const visit = useRef(0);
  useFocusEffect(useCallback(() => () => {
    visit.current += 1;
    setStep('ready');
  }, []));
  const there = useNotes().some((note) => typeof step === 'object' && note.id === step.kept);
  const money = useMoneyWords(ride, role);
  const name = nameOf(ride, otherSide(role), t);
  if (there) return <Notice live title={t('keep.done')}>{`${t('keep.doneBody')} ${money}`}</Notice>;
  const keep = () => {
    setStep('busy');
    const now = visit.current;
    const say = (next: typeof step) => { if (visit.current === now) setStep(next); };
    notes.keep(ride.id).then((kept) => say({ kept }), () => say('failed'));
  };
  const going = ['on_the_way', 'arrived', 'in_trip'].includes(ride.state);
  return (
    <Section title={t('keep.title')}>
      <Text>{t(role === 'rider' ? 'keep.rider' : 'keep.driver', { name })}</Text>
      {role === 'driver' ? <Text>{t(going ? 'keep.noRiderYet' : 'keep.noRider')}</Text> : null}
      <Text>{money}</Text>
      {step === 'failed' ? <Notice live kind="warn" title={t('keep.failed')} /> : null}
      <Button kind="secondary" label={t('keep.go')} loading={step === 'busy'} onPress={keep} />
    </Section>
  );
}
