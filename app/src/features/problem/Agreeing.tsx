import { useState } from 'react';
import { View } from 'react-native';
import { RULES, formatUsd, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button, ConfirmDialog, Notice, Screen, SplitBar, Text } from '@/ui';
import { BothSides } from './BothSides';
import { DangerRow } from './DangerRow';
import { GiveIn } from './GiveIn';
import { OfferSheet } from './OfferSheet';
import { canAccept, nameOf, otherSide, turnOf, wants } from './sides';
import { SkipWait } from './SkipWait';
import { Story } from './Story';
import { reasonFor } from './suggestion';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';
import { useRideBackground } from './useRideBackground';
import { useWhen } from './when';

/** The longest one group of neighbors can take. */
const PANEL_HOURS = (RULES.clocks.panelSeating + RULES.clocks.panelVoting) / 3600;

/** The first day: the two people try to settle it themselves. */
export function Agreeing({ ride, role }: { ride: Ride; role: Role }) {
  const t = useT('problem');
  const when = useWhen();
  const { act, busy, trouble } = useAct(ride.id);
  const [offering, setOffering] = useState(false);
  const [asking, setAsking] = useState(false);
  const [accepting, setAccepting] = useState<number | null>(null); // the amount this person saw when the question opened
  const [sent, setSent] = useState(0); // after your own answer the page starts at its top again, where the news is
  const problem = ride.problem!;
  const fare = ride.quote.totalCents;
  const other = otherSide(role);
  const name = nameOf(ride, other);
  const myTurn = turnOf(problem) === role;
  const cents = wants(problem, myTurn ? other : role) ?? 0;
  const amount = formatUsd(cents);
  const until = when(ride.stateDeadlineAt ?? 0);
  const yes = role === 'rider' ? t('turn.accept', { amount }) : t('turn.give', { amount });

  const accept = async (seen: number) => {
    await act(canAccept(problem, role) ? { type: 'accept_offer', by: role, refundCents: seen } : { type: 'offer', by: role, refundCents: seen });
    setAccepting(null);
    setSent((n) => n + 1);
  };
  const offer = async (refundCents: number) => {
    await act({ type: 'offer', by: role, refundCents });
    setOffering(false);
    setSent((n) => n + 1);
  };
  const seen = accepting ?? 0;
  const deal = { amount: formatUsd(seen), rest: formatUsd(fare - seen), name };

  const title = !myTurn ? t('turn.waiting', { name }) : role === 'rider' ? t('turn.offers', { name, amount }) : t('turn.asks', { name, amount });
  const lead = myTurn ? t('turn.by', { when: until })
    : role === 'rider' ? t('turn.youAsked', { amount, name, when: until }) : t('turn.youOffered', { amount, name, when: until });
  // Said before anything else: asking the neighbors ends every offer.
  const closes = !myTurn || cents === fare ? t('ask.closes', { name }) : role === 'rider' ? t('ask.closesOffer', { name, amount }) : t('ask.closesAsk', { name, amount });
  const otherAmount = myTurn ? (role === 'rider' ? t('turn.askOther') : t('turn.other')) : role === 'rider' ? t('turn.changeAsk') : t('turn.changeOffer');

  return (
    <>
      <Screen
        key={sent}
        back
        map={useRideBackground(ride, role)}
        title={title}
        lead={lead}
        footer={(
          <>
            {myTurn ? <Button label={yes} onPress={() => setAccepting(cents)} /> : null}
            <Button kind="secondary" label={otherAmount} onPress={() => setOffering(true)} />
            <Button kind="secondary" label={t('turn.neighbors')} onPress={() => setAsking(true)} />
          </>
        )}
      >
        <TroubleNotice trouble={trouble} name={name} />
        <View style={{ gap: 8 }}>
          <Text variant="bodyBold">{myTurn ? t('turn.ifYes') : t('turn.ifTheyYes', { name })}</Text>
          <SplitBar fareCents={fare} refundCents={cents} viewer={role} />
        </View>
        {myTurn ? null : <SkipWait rideId={ride.id} />}
        {problem.suggestion ? (
          <Notice title={t('suggest.title', { amount: formatUsd(problem.suggestion.refundCents) })}>{`${reasonFor(ride, problem.suggestion.ruleId, t)} ${t('suggest.only')}`}</Notice>
        ) : null}
        <BothSides ride={ride} role={role} />
        <Story ride={ride} role={role} />
        <GiveIn ride={ride} role={role} />
        <DangerRow rideId={ride.id} />
      </Screen>
      <OfferSheet
        ride={ride} role={role} open={offering} busy={busy} onClose={() => setOffering(false)}
        onSend={(refundCents) => void offer(refundCents)}
      />
      <ConfirmDialog
        open={accepting !== null}
        title={t('accept.title', { amount: formatUsd(seen) })}
        body={role === 'rider' ? t('accept.bodyRider', deal) : t('accept.bodyDriver', deal)}
        confirmLabel={t('accept.yes')}
        cancelLabel={t('accept.no')}
        loading={busy}
        onConfirm={() => void accept(seen)}
        onClose={() => setAccepting(null)}
      />
      <ConfirmDialog
        open={asking}
        title={t('ask.title')}
        body={`${closes} ${t('ask.body', { hours: PANEL_HOURS })} ${t('ask.final')}`}
        confirmLabel={t('ask.yes')}
        cancelLabel={t('ask.no')}
        loading={busy}
        onConfirm={() => void act({ type: 'ask_panel', by: role }).then(() => setAsking(false))}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
