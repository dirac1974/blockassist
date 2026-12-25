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

/** After answering: first only thanks and a date, and the result once voting has ended. Says so if the answer does not count. */
export function CaseAfter({ item }: { item: ReviewCase }) {
  const router = useRouter();
  const t = useT('reviewer');
  const shares = useT('problem');
  const when = useWhen();
  const kindName = useKindName();
  const { result, myVote, fareCents, seat } = item;
  const early = result?.how === 'agreed' ? t('result.agreed') : result?.how === 'conceded' ? t(result.gaveIn === 'driver' ? 'result.driverGaveIn' : 'result.riderGaveIn') : null; // the two were faster
  const answerName = (v: VoteChoice) => (v === 'cannot_tell' ? t('vote.cannot') : `${shares(`share.${v}`)}, ${formatUsd(refundFor(fareCents, v))}`);
  const amount = formatUsd(result?.refundCents ?? 0);
  const decided = result?.how === 'panel';

  const open = {
    waiting: { title: t('waiting.title'), lead: t('waiting.lead'), body: [t('waiting.when', { when: when(item.closesAt) }), t('waiting.phone')] },
    seated: { title: t('sent.title'), lead: t('sent.lead'), body: [t('sent.wait', { when: when(item.closesAt) })] },
    not_needed: { title: t('notNeeded.title'), lead: t('notNeeded.lead'), body: [t('notNeeded.body')] },
    missed: { title: t('missed.title'), lead: t('missed.lead'), body: [t('missed.body')] },
    group_undecided: { title: t('undecided.title'), lead: t('undecided.lead'), body: [t('undecided.body')] },
  }[seat];
  const title = !result ? open.title : early ?? (decided ? t('result.title') : t('result.undecided'));
  const lead = !result ? open.lead : early ? t('result.faster', { amount }) : decided ? t('result.lead', { amount }) : t('result.undecidedLead', { amount });
  const mine = (refundCents: number, vote: VoteChoice): string => {
    if (early) return t('result.fasterMine');
    switch (seat) {
      case 'missed': return t('result.missed');
      case 'group_undecided': return t(decided ? 'result.otherGroup' : 'result.noGroup');
      case 'seated': return vote === 'cannot_tell' ? t('result.cannot') : refundFor(fareCents, vote) === refundCents ? t('result.same') : t('result.other');
      default: return t('result.notNeeded');
    }
  };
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
      footer={<Button label={shares('result.done')} onPress={() => router.replace('/')} />}
    >
      {result ? <SplitBar fareCents={fareCents} refundCents={result.refundCents} viewer={null} /> : null}
      {result && decided ? <Votes votes={result.votes} fareCents={fareCents} /> : null}
      <View>
        <FactRow label={t('read.about')} value={kindName(item.kind)} />
        {myVote === null ? null : <FactRow label={t('sent.yours')} value={answerName(myVote)} strong />}
      </View>
      {result && myVote !== null ? <Text>{mine(result.refundCents, myVote)}</Text> : null}
      {result ? null : open.body.map((text) => <Text key={text}>{text}</Text>)}
      {myVote === null ? null : <Notice title={t('sent.credit', { credit: CREDIT })}>{t('desk.practiceCredit')}</Notice>}
      {result ? null : <SkipWait rideId={item.id} />}
    </Screen>
  );
}
