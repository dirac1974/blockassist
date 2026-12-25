import { useState } from 'react';
import { View } from 'react-native';
import { availableActions, formatUsd, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { useNow } from '@/state';
import { ConfirmDialog, ListRow } from '@/ui';
import { nameOf, otherSide, wants } from './sides';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';

type Trouble = ReturnType<typeof useAct>['trouble'];
export interface GivingIn { asking: boolean; ask: () => void; close: () => void; confirm: () => void; busy: boolean; trouble: Trouble }

/** Belongs to the whole problem page: the page below starts afresh with every answer, and an open question has to stay. */
export function useGivingIn(ride: Ride, role: Role): GivingIn {
  const { act, busy, trouble } = useAct(ride.id);
  const [asking, setAsking] = useState(false);
  const close = () => setAsking(false);
  return { asking, ask: () => setAsking(true), close, confirm: () => void act({ type: 'concede', by: role }).then(close), busy, trouble };
}

/** Only the person who reported can drop the problem. A rider who was reported pays instead. */
function useWords(ride: Ride, role: Role) {
  const t = useT('problem');
  const other = otherSide(role);
  const deal = { name: nameOf(ride, other, t), amount: formatUsd(ride.quote.totalCents) };
  const offered = ride.state === 'agreeing' && ride.problem!.offers.some((o) => o.by === other) ? wants(ride.problem!, other) : null;
  const theirs = offered === null ? '' : t(role === 'rider' ? 'giveIn.theyOffer' : 'giveIn.theyAsk', { name: deal.name, amount: formatUsd(offered) });
  return role === 'driver'
    ? { theirs, row: t('giveIn.back'), note: t('giveIn.driverNote', deal), title: t('giveIn.backTitle', deal), body: t('giveIn.driverBody', deal), yes: t('giveIn.backYes') }
    : {
      theirs, note: t('giveIn.riderNote', deal), body: t('giveIn.riderBody', deal),
      ...(ride.problem!.reportedBy === 'rider'
        ? { row: t('giveIn.drop'), title: t('giveIn.dropTitle'), yes: t('giveIn.dropYes') }
        : { row: t('giveIn.pay'), title: t('giveIn.payTitle', deal), yes: t('giveIn.payYes') }),
    };
}

/** Letting the other person have everything. Always possible, never suggested: a plain row far down the page. */
export function GiveIn({ ride, role, givingIn }: { ride: Ride; role: Role; givingIn: GivingIn }) {
  const t = useT('problem');
  const now = useNow();
  const words = useWords(ride, role);
  if (!availableActions(ride, role, now).includes('concede')) return null;
  return (
    <View>
      <TroubleNotice trouble={givingIn.trouble} name={nameOf(ride, otherSide(role), t)} />
      <ListRow title={words.row} detail={words.note} onPress={givingIn.ask} />
    </View>
  );
}

export function GiveInQuestion({ ride, role, givingIn }: { ride: Ride; role: Role; givingIn: GivingIn }) {
  const t = useT('problem');
  const words = useWords(ride, role);
  return (
    <ConfirmDialog
      open={givingIn.asking}
      title={words.title}
      body={[words.body, words.theirs, t('giveIn.final'), ride.state === 'panel' ? t('giveIn.stops') : ''].filter(Boolean).join(' ')}
      confirmLabel={words.yes}
      cancelLabel={t('giveIn.no')}
      loading={givingIn.busy}
      onConfirm={givingIn.confirm}
      onClose={givingIn.close}
    />
  );
}
