import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { choiceAmounts, formatUsd, refundFor, suggestRefund, type ProblemKind, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button, ChoiceGroup, List, ListRow, Screen, Section, Text, TextField, type IconName } from '@/ui';
import { LONGEST } from './BothSides';
import { useRideBackground } from './useRideBackground';
import type { Draft, Step } from './draft';
import { nameOf, otherSide } from './sides';
import { reasonFor } from './suggestion';
import { TroubleNotice } from './TroubleNotice';
import { useAct } from './useAct';
import { useThen } from './useThen';
import { useWhen } from './when';

const RIDER_KINDS = ['wrong_place', 'very_late', 'wrong_route', 'car_condition', 'behaviour', 'wrong_charge', 'lost_item', 'something_else'] as const satisfies readonly ProblemKind[];
const DRIVER_KINDS = ['damage_or_mess', 'behaviour', 'very_late', 'wrong_route', 'lost_item', 'something_else'] as const satisfies readonly ProblemKind[];
const ICONS: Partial<Record<ProblemKind, IconName>> = {
  wrong_place: 'pin', very_late: 'clock', wrong_route: 'navigate', car_condition: 'car', behaviour: 'user', wrong_charge: 'money', lost_item: 'search', damage_or_mess: 'car', something_else: 'message',
};

interface Props {
  ride: Ride;
  role: Role;
  draft: Draft;
  change: (patch: Partial<Draft>) => void;
  clear: () => void;
  onLeave?: () => void; // back from the first question; without it, the page before
}

/** The name of these two says too little: without words nobody could answer or judge. */
const needsWords = (kind: ProblemKind | null) => kind === 'lost_item' || kind === 'something_else';

/** The step a draft can really be on: never past a question that has no answer yet. */
function stepOf(draft: Draft, hasNote: boolean): Step {
  const { step, kind, back, words } = draft;
  if (step === null || step === 'danger') return 'danger';
  if (step === 'what' || kind === null || (kind === 'lost_item' && hasNote)) return 'what';
  if (kind === 'lost_item') return step === 'check' && words.trim() ? 'check' : 'words';
  if (step === 'fair' || back === null || (back === 0 && hasNote)) return 'fair';
  if (step === 'check' && needsWords(kind) && !words.trim()) return 'words';
  return step;
}

/** Safety first, then one question at a time. Nothing is sent before the last page. */
export function ReportFlow({ ride, role, draft, change, clear, onLeave }: Props) {
  const router = useRouter();
  const t = useT('problem');
  const whenText = useWhen('when.onDay');
  const then = useThen();
  const { act, busy, trouble } = useAct(ride.id);
  const hasNote = ride.problem !== null; // a second note is not possible, only an amount
  const step = stepOf(draft, hasNote);
  const { kind, back, words } = draft;
  const tell = (k: ProblemKind) => (role === 'rider' ? t(`tell.rider.${k as (typeof RIDER_KINDS)[number]}`) : t(`tell.driver.${k as (typeof DRIVER_KINDS)[number]}`));
  const lost = kind === 'lost_item';
  const unnamed = kind === 'something_else';
  const isNote = lost || back === 0;
  const fare = ride.quote.totalCents;
  const other = otherSide(role);
  const name = nameOf(ride, other, t);
  const order: Step[] = lost ? ['danger', 'what', 'words', 'check'] : ['danger', 'what', 'fair', 'words', 'check'];
  const go = (to: Step) => change({ step: to });
  const at = order.indexOf(step);
  const page = {
    key: step,
    lead: t('flow.step', { step: at + 1, total: order.length }),
    map: useRideBackground(ride, role),
    back: at === 0 ? (onLeave ? { onPress: onLeave } : true) : { onPress: () => go(order[at - 1]!) },
  } as const;

  const amounts = choiceAmounts(fare);
  const refundOf = (bps: number) => refundFor(fare, bps);
  const suggestion = suggestRefund(ride);

  async function send() {
    const askedCents = isNote ? null : refundOf(back!);
    if (!(await act({ type: 'report', by: role, kind: kind!, askedCents, statement: words.trim() || null }))) return;
    clear();
    // The amount also goes as an offer, so the other side can say yes with one tap. If this fails the report still stands.
    if (askedCents !== null) await act({ type: 'offer', by: role, refundCents: askedCents });
  }

  if (step === 'danger') {
    return (
      <Screen {...page} title={t('flow.danger.title')}>
        <View style={{ gap: 12 }}>
          <Button kind="danger" label={t('flow.danger.yes')} onPress={() => router.push({ pathname: '/safety/[id]', params: { id: ride.id } })} />
          <Text variant="small" tone="soft">{t('flow.danger.yesNote')}</Text>
        </View>
        <Button kind="secondary" label={t('flow.danger.no')} onPress={() => go('what')} />
      </Screen>
    );
  }

  if (step === 'what') {
    const kinds: readonly ProblemKind[] = role === 'rider' ? RIDER_KINDS : DRIVER_KINDS;
    return (
      <Screen {...page} title={t('flow.what.title')}>
        <List>
          {kinds.filter((k) => !(hasNote && k === 'lost_item')).map((k) => (
            <ListRow key={k} icon={ICONS[k]} title={tell(k)} onPress={() => change({ kind: k, step: k === 'lost_item' ? 'words' : 'fair' })} />
          ))}
        </List>
      </Screen>
    );
  }

  if (step === 'fair') {
    const note = {
      value: 0, label: t('flow.fair.note'),
      detail: role === 'rider' ? t('flow.fair.noteRider', { name }) : t('flow.fair.noteDriver', { amount: formatUsd(fare) }),
    };
    const money = amounts.filter((a) => a.bps > 0).map((a) => ({
      value: a.bps, label: t(`share.${a.bps as 2500 | 5000 | 7500 | 10000}`), amount: formatUsd(a.refundCents),
      icon: suggestion?.refundCents === a.refundCents ? 'star' as const : undefined,
      detail: [
        role === 'driver' ? `${t('flow.fair.youKeep', { amount: formatUsd(a.driverCents) })}.` : '',
        suggestion?.refundCents === a.refundCents ? t('flow.fair.suggested', { why: reasonFor(ride, suggestion.ruleId, t) }) : '',
      ].filter(Boolean).join(' ') || undefined,
    }));
    // From least to most, as neighbors see it. What the app suggests is mostly small, so it is in sight at once.
    const options = hasNote ? money : role === 'rider' ? [...money, note] : [note, ...money];
    return (
      <Screen {...page} title={t('flow.fair.title')} footer={<Button label={t('flow.next')} disabledReason={back === null || (hasNote && back === 0) ? t('flow.fair.pick') : null} onPress={() => go('words')} />}>
        {role === 'driver' ? <Text variant="small">{t('flow.fair.limit')}</Text> : null}
        <ChoiceGroup label={t('flow.fair.title')} showLabel={false} value={back} onChange={(bps) => change({ back: bps })} options={options} />
        {suggestion ? <Text variant="small">{t('suggest.only')}</Text> : null}
      </Screen>
    );
  }

  if (step === 'words') {
    const empty = !words.trim();
    return (
      <Screen
        {...page}
        title={lost ? t('flow.words.lostTitle') : unnamed ? t('flow.words.elseTitle') : t('flow.words.title')}
        footer={<Button label={t('flow.next')} disabledReason={empty && needsWords(kind) ? t(lost ? 'flow.words.lostNeeded' : 'flow.words.elseNeeded') : null} onPress={() => go('check')} />}
      >
        {unnamed && !isNote ? <Text>{t('flow.words.elseHint')}</Text> : null}
        <TextField
          multiline
          label={lost ? t('flow.words.lostLabel') : unnamed ? t('flow.words.elseLabel') : t('flow.words.label')}
          hint={lost ? t('flow.words.lostHint', { name }) : isNote ? t('flow.words.hintNote', { name }) : t('flow.words.hintPanel', { name })}
          value={words}
          onChangeText={(text) => change({ words: text })}
          maxLength={LONGEST}
        />
      </Screen>
    );
  }

  const paidAt = whenText(ride.stateDeadlineAt ?? 0);
  const next = !isNote ? t('flow.check.nextMoney', { name, then }) : role === 'rider' ? t('flow.check.nextNoteRider', { name, when: paidAt }) : t('flow.check.nextNoteDriver', { name, when: paidAt });
  const fair = isNote ? t('flow.fair.note')
    : role === 'rider' ? t('flow.check.backAmount', { amount: formatUsd(refundOf(back!)) }) : t('flow.check.toRider', { amount: formatUsd(refundOf(back!)), name });
  return (
    <Screen {...page} title={t('flow.check.title')} footer={<Button label={t('flow.check.send', { name })} loading={busy} onPress={() => void send()} />}>
      <TroubleNotice trouble={trouble} name={name} />
      <View style={{ gap: 4 }}>
        <Text variant="small" tone="soft">{t('flow.check.change')}</Text>
        <List>
          <ListRow title={t('flow.check.what')} detail={tell(kind!)} onPress={() => go('what')} />
          {lost ? null : <ListRow title={t('flow.check.fair')} detail={fair} onPress={() => go('fair')} />}
          <ListRow title={t('flow.check.words')} detail={words.trim() || t('flow.check.noWords')} onPress={() => go('words')} />
        </List>
      </View>
      <Section title={t('flow.check.next')}>
        <Text>{next}</Text>
      </Section>
    </Screen>
  );
}
