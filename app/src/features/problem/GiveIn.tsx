import { useState } from 'react';
import { View } from 'react-native';
import { availableActions, formatUsd, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { useNow } from '@/state';
import { ConfirmDialog, ListRow } from '@/ui';
import { nameOf, otherSide } from './sides';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';

/** Letting the other person have everything. Always possible, never suggested: a plain row far down the page. */
export function GiveIn({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const now = useNow();
  const { act, busy, trouble } = useAct(ride.id);
  const [asking, setAsking] = useState(false);
  if (!availableActions(ride, role, now).includes('concede')) return null;

  const deal = { name: nameOf(ride, otherSide(role)), amount: formatUsd(ride.quote.totalCents) };
  // Only the person who reported can drop the problem. A rider who was reported pays instead.
  const words = role === 'driver'
    ? { row: t('giveIn.back'), note: t('giveIn.driverNote', deal), title: t('giveIn.backTitle', deal), body: t('giveIn.driverBody', deal), yes: t('giveIn.backYes') }
    : {
      note: t('giveIn.riderNote', deal), body: t('giveIn.riderBody', deal),
      ...(ride.problem!.reportedBy === 'rider'
        ? { row: t('giveIn.drop'), title: t('giveIn.dropTitle'), yes: t('giveIn.dropYes') }
        : { row: t('giveIn.pay'), title: t('giveIn.payTitle', deal), yes: t('giveIn.payYes') }),
    };
  return (
    <View>
      <TroubleNotice trouble={trouble} name={deal.name} />
      <ListRow title={words.row} detail={words.note} onPress={() => setAsking(true)} />
      <ConfirmDialog
        open={asking}
        title={words.title}
        body={[words.body, t('giveIn.final'), ride.state === 'panel' ? t('giveIn.stops') : ''].filter(Boolean).join(' ')}
        confirmLabel={words.yes}
        cancelLabel={t('giveIn.no')}
        loading={busy}
        onConfirm={() => void act({ type: 'concede', by: role }).then(() => setAsking(false))}
        onClose={() => setAsking(false)}
      />
    </View>
  );
}
