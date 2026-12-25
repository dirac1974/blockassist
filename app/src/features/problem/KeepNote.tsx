import { useState } from 'react';
import { RULES, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { Button, Notice, Section, Text } from '@/ui';
import { nameOf, otherSide } from './sides';
import { useWhen } from './when';

const DAY = 86_400;

/** What a note does to the money: nothing. And what does change it, with who sees that. */
function useMoneyWords(ride: Ride, role: Role): string {
  const t = useT('problem');
  const when = useWhen();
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
    default: {
      const count = RULES.clocks.payoutAfterEndedByPerson / DAY;
      return rider ? `${t('keep.payRiding', { name, count })} ${t('keep.payKnows', { name })}` : t('keep.earnRiding', { name, count });
    }
  }
}

/** Says that the note is there only until this page is left: the phone may be watched. */
export function KeepNote({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const { notes } = useServices();
  const [step, setStep] = useState<'ready' | 'busy' | 'done' | 'failed'>('ready');
  const money = useMoneyWords(ride, role);
  const name = nameOf(ride, otherSide(role), t);
  if (step === 'done') return <Notice live title={t('keep.done')}>{`${t('keep.doneBody')} ${money}`}</Notice>;
  const keep = () => {
    setStep('busy');
    notes.keep(ride.id).then(() => setStep('done'), () => setStep('failed'));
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
