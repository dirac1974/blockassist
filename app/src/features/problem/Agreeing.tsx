import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, panelTimes, type Ride, type Role } from '@blockassist/core';
import { capital, useT } from '@/i18n';
import { useNeighborsCanDecide } from '@/state';
import { Button, ConfirmDialog, Notice, Screen, SplitBar, Text } from '@/ui';
import { BothSides, Said } from './BothSides';
import { DangerRow } from './DangerRow';
import { GiveIn, type GivingIn } from './GiveIn';
import { OfferSheet } from './OfferSheet';
import { pageOf } from './news';
import { canAccept, nameOf, otherSide, saidNo, turnOf, wants } from './sides';
import { SkipWait } from './SkipWait';
import { Story } from './Story';
import { reasonFor } from './suggestion';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';
import { useRideBackground } from './useRideBackground';
import { useThen } from './useThen';
import { useWhen } from './when';

/** The first day: the two people try to settle it themselves. */
export function Agreeing({ ride, role, givingIn }: { ride: Ride; role: Role; givingIn: GivingIn }) {
  const t = useT('problem');
  const when = useWhen();
  const then = useThen();
  const neighbors = useNeighborsCanDecide();
  const { act, busy, trouble } = useAct(ride.id);
  const [offering, setOffering] = useState(false);
  const [asking, setAsking] = useState(false);
  const [accepting, setAccepting] = useState<number | null>(null); // the amount this person saw when the question opened
  const problem = ride.problem!;
  const fare = ride.quote.totalCents;
  const other = otherSide(role);
  const name = nameOf(ride, other, t);
  const no = saidNo(problem, role);
  const myTurn = turnOf(problem) === role;
  const cents = wants(problem, myTurn ? other : role) ?? 0;
  const amount = formatUsd(cents);
  const times = panelTimes(problem.reportedAt);
  const settledBy = { when: when(times.settledBy) };
  const until = when(ride.stateDeadlineAt ?? 0);
  const yes = role === 'rider' ? t('turn.accept', { amount }) : t('turn.give', { amount });

  const accept = async (seen: number) => {
    await act(canAccept(problem, role) ? { type: 'accept_offer', by: role, refundCents: seen } : { type: 'offer', by: role, refundCents: seen });
    setAccepting(null);
  };
  const offer = async (refundCents: number) => {
    await act({ type: 'offer', by: role, refundCents });
    setOffering(false);
  };
  const seen = accepting ?? 0;
  const deal = { amount: formatUsd(seen), rest: formatUsd(fare - seen), name };

  const title = no ? t('turn.no', { name }) : !myTurn ? t('turn.waiting', { name }) : role === 'rider' ? t('turn.offers', { name, amount }) : t('turn.asks', { name, amount });
  const lead = myTurn ? t('turn.by', { when: until, then })
    : no ? (role === 'rider' ? t('turn.noAsked', { amount, when: until, then }) : t('turn.noOffered', { amount, when: until, then }))
    : role === 'rider' ? t('turn.youAsked', { amount, name, when: until, then }) : t('turn.youOffered', { amount, name, when: until, then });
  // Said before anything else: asking the neighbors ends every offer.
  const closes = !myTurn || cents === fare ? t('ask.closes', { name }) : role === 'rider' ? t('ask.closesOffer', { name, amount }) : t('ask.closesAsk', { name, amount });
  const otherAmount = myTurn ? (role === 'rider' ? t('turn.askOther') : t('turn.other')) : role === 'rider' ? t('turn.changeAsk') : t('turn.changeOffer');

  return (
    <>
      <Screen
        key={pageOf(ride, role)} // after every answer the page starts at its top again, where the news is
        back
        map={useRideBackground(ride, role)}
        title={title}
        lead={lead}
        footer={(
          <>
            {myTurn ? <Button label={yes} onPress={() => setAccepting(cents)} /> : null}
            {no && neighbors ? <Button label={t('turn.neighbors')} onPress={() => setAsking(true)} /> : null}
            <Button kind="secondary" label={otherAmount} onPress={() => setOffering(true)} />
            {no || !neighbors ? null : <Button kind="secondary" label={t('turn.neighbors')} onPress={() => setAsking(true)} />}
          </>
        )}
      >
        <TroubleNotice trouble={trouble} name={name} />
        {no ? <Said who={capital(name)} text={problem.statement[other]} /> : (
          <View style={{ gap: 8 }}>
            <Text variant="bodyBold">{myTurn ? t('turn.ifYes') : t('turn.ifTheyYes', { name })}</Text>
            <SplitBar fareCents={fare} refundCents={cents} viewer={role} />
          </View>
        )}
        {(myTurn || no) && neighbors ? null : <SkipWait rideId={ride.id} />}
        {neighbors ? null : (
          <Notice title={t('short.title')}>{`${t('short.why')} ${ride.startedAt === null ? t('short.ruleNotStarted', settledBy) : t('short.rule', settledBy)}`}</Notice>
        )}
        {problem.suggestion ? (
          <Notice title={t('suggest.title', { amount: formatUsd(problem.suggestion.refundCents) })}>{`${reasonFor(ride, problem.suggestion.ruleId, t)} ${t('suggest.only')}`}</Notice>
        ) : null}
        <BothSides ride={ride} role={role} onlyMine={no} />
        <Story ride={ride} role={role} />
        <GiveIn ride={ride} role={role} givingIn={givingIn} />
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
        body={`${closes} ${t('ask.body', { draw: when(times.firstDraw), when: when(times.firstDecision), last: when(times.settledBy) })} ${t('ask.final')}`}
        confirmLabel={t('ask.yes')}
        cancelLabel={t('ask.no')}
        loading={busy}
        onConfirm={() => void act({ type: 'ask_panel', by: role }).then(() => setAsking(false))}
        onClose={() => setAsking(false)}
      />
    </>
  );
}
