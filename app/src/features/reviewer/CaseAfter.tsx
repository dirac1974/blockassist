import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { RULES, formatUsd, refundFor, type VoteChoice } from '@blockassist/core';
import { useT } from '@/i18n';
import type { ReviewCase } from '@/ports';
import { Button, FactRow, Notice, Screen, SplitBar, Text, announce } from '@/ui';
import { SkipWait } from '../problem/SkipWait';
import { Votes } from '../problem/Votes';
import { useWhen } from '../problem/when';
import { useKindName } from './useKindName';

const CREDIT = formatUsd(RULES.panel.reviewerCreditCents, { short: true });

/** After answering: first only thanks and a date, and the result once voting has ended. */
export function CaseAfter({ item }: { item: ReviewCase }) {
  const router = useRouter();
  const t = useT('reviewer');
  const shares = useT('problem');
  const when = useWhen();
  const kindName = useKindName();
  const { result, myVote, fareCents } = item;
  const answerName = (v: VoteChoice) => (v === 'cannot_tell' ? t('vote.cannot') : `${shares(`share.${v}`)}, ${formatUsd(refundFor(fareCents, v))}`);
  const amount = formatUsd(result?.refundCents ?? 0);
  const decided = result !== null && result.votes.filter((v) => v !== 'cannot_tell').length >= RULES.panel.quorum;

  const title = !result ? t('sent.title') : decided ? t('result.title') : t('result.undecided');
  const lead = !result ? t('sent.lead') : decided ? t('result.lead', { amount }) : t('result.undecidedLead', { amount });
  const before = useRef(title);
  useEffect(() => {
    if (before.current !== title) announce(Platform.OS === 'web' ? lead : `${title}. ${lead}`);
    before.current = title;
  }, [title, lead]);

  return (
    <Screen
      key={title} // the result starts at the top of the page
      back={{ to: '/review' }}
      title={title}
      lead={lead}
      footer={<Button label={t('case.toDesk')} onPress={() => router.replace('/review')} />}
    >
      {result ? <SplitBar fareCents={fareCents} refundCents={result.refundCents} viewer={null} /> : null}
      {result && decided ? <Votes votes={result.votes} fareCents={fareCents} /> : null}
      <View>
        <FactRow label={t('read.about')} value={kindName(item.kind)} />
        {myVote === null ? null : <FactRow label={t('sent.yours')} value={answerName(myVote)} strong />}
      </View>
      {result && myVote !== null ? (
        <Text>{myVote === 'cannot_tell' ? t('result.cannot') : refundFor(fareCents, myVote) === result.refundCents ? t('result.same') : t('result.other')}</Text>
      ) : null}
      {result ? null : <Text>{t('sent.wait', { when: when(item.closesAt) })}</Text>}
      {myVote === null ? null : <Notice title={t('sent.credit', { credit: CREDIT })}>{t('desk.practiceCredit')}</Notice>}
      {result ? null : <SkipWait rideId={item.id} />}
    </Screen>
  );
}
