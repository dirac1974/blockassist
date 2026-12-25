import { useState } from 'react';
import { availableActions, clockMs, type Ride, type Role } from '@blockassist/core';
import { clock, useLanguage, useT } from '@/i18n';
import { useNow } from '@/state';
import { Button, ConfirmDialog, Notice, Section, Text } from '@/ui';
import { nameOf, otherSide } from './sides';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';

/** Before anybody has got in: the ordinary Cancel, and what the other one sees of it. Whether to use it is up to the person. */
export function CallOff({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const { lang } = useLanguage();
  const now = useNow();
  const { act, busy, trouble } = useAct(ride.id);
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  const name = nameOf(ride, otherSide(role), t);
  if (done) return <Notice live title={t('danger.outDone')}>{t('danger.outDoneBody', { name })}</Notice>;
  if (ride.state !== 'on_the_way' && ride.state !== 'arrived') return null;
  const may = availableActions(ride, role, now).includes('cancel');
  const body = role === 'rider' ? t('danger.outRiderBody', { name }) : t('danger.outDriverBody', { name });
  return (
    <Section title={t(role === 'rider' ? 'danger.outRider' : 'danger.outDriver')}>
      <Text>{may ? body : t('danger.outLater', { name, time: clock(ride.arrivedAt! + clockMs('driverMayLeaveAfter'), lang) })}</Text>
      <TroubleNotice trouble={trouble} name={name} />
      {may ? <Button kind="secondary" label={t('danger.outGo')} onPress={() => setAsking(true)} /> : null}
      <ConfirmDialog
        open={asking && may} danger loading={busy} title={t('danger.outAsk')} body={body}
        confirmLabel={t('danger.outGo')} cancelLabel={t('danger.outKeep')}
        onConfirm={() => void act({ type: 'cancel', by: role }).then((ok) => { setAsking(false); setDone(ok); })} onClose={() => setAsking(false)}
      />
    </Section>
  );
}
