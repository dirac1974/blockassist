import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { useMe, useRide } from '@/state';
import { Button, EmptyState, Screen, Text, announce } from '@/ui';
import { Agreeing } from './Agreeing';
import { Deciding } from './Deciding';
import { useDraft } from './draft';
import { NotePage } from './NotePage';
import { ReportFlow } from './ReportFlow';
import { Settled } from './Settled';
import { nameOf, otherSide, sideOf, turnOf } from './sides';
import { useWhen } from './when';

/** Everything about one problem, from the first question to the result. The same page serves both people on the ride. */
export default function Problem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ride = useRide(id);
  const me = useMe();
  if (!ride) return <Missing />;
  const role = sideOf(ride, me?.id);
  return <Page key={ride.id} ride={ride} role={role} />;
}

function Page({ ride, role }: { ride: Ride; role: Role }) {
  const { draft, change, clear } = useDraft(ride.id);
  useNews(ride, role);
  const { problem, state } = ride;
  const isNote = problem !== null && problem.askedCents === null;

  if (state === 'safety_hold') return <Redirect href={{ pathname: '/safety/[id]', params: { id: ride.id } }} />;
  if (state === 'agreeing') return <Agreeing ride={ride} role={role} />;
  if (state === 'panel') return <Deciding ride={ride} role={role} />;
  if (state === 'ended' && (!problem || draft.step !== null)) {
    return <ReportFlow ride={ride} role={role} draft={draft} change={change} clear={clear} onLeave={problem ? () => change({ step: null }) : undefined} />;
  }
  if (isNote) {
    const kind = problem.kind === 'lost_item' ? null : problem.kind;
    return <NotePage ride={ride} role={role} onMoney={() => change({ step: 'danger', kind, back: null, words: problem.statement[role] ?? '' })} />;
  }
  if (state === 'settled' && problem) return <Settled ride={ride} role={role} />;
  if (state === 'settled' || state === 'cancelled') return <Closed ride={ride} />;
  return <StillRiding ride={ride} role={role} />;
}

/** Says out loud when the page moves on by itself: an answer came, the neighbors decided. */
function useNews(ride: Ride, role: Role): void {
  const t = useT('problem');
  const { problem, state, settlement } = ride;
  const name = nameOf(ride, otherSide(role));
  const news = state === 'agreeing' ? (turnOf(problem!) === role ? t('story.yourTurn') : null)
    : state === 'panel' ? (problem!.panel!.phase === 'seating' ? t('panel.finding') : t('panel.deciding'))
      : settlement?.how === 'panel' ? t('result.panel') : settlement?.how === 'agreed' ? t('result.agreed', { name }) : settlement?.how === 'fallback' ? t('result.fallback') : null;
  const before = useRef(news);
  useEffect(() => {
    if (news && news !== before.current) announce(news);
    before.current = news;
  }, [news]);
}

function StillRiding({ ride, role }: { ride: Ride; role: Role }) {
  const router = useRouter();
  const t = useT('problem');
  const goBack = () => router.replace(role === 'driver' ? '/drive' : { pathname: '/ride/live/[id]', params: { id: ride.id } });
  return (
    <Screen back title={t('flow.danger.title')}>
      <View style={{ gap: 12 }}>
        <Button kind="danger" label={t('flow.danger.yes')} onPress={() => router.push({ pathname: '/safety/[id]', params: { id: ride.id } })} />
        <Text variant="small" tone="soft">{t('flow.danger.yesNote')}</Text>
      </View>
      <Button kind="secondary" label={t('now.back')} onPress={goBack} />
      <Text>{t('now.body')}</Text>
    </Screen>
  );
}

function Closed({ ride }: { ride: Ride }) {
  const router = useRouter();
  const t = useT('problem');
  const when = useWhen();
  return (
    <Screen
      back
      title={t('closed.title')}
      footer={<Button label={t('result.receipt')} onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: ride.id } })} />}
    >
      <Text>{ride.state === 'cancelled' ? t('closed.cancelled') : t('closed.paid', { when: when(ride.settlement!.at) })}</Text>
    </Screen>
  );
}

function Missing() {
  const router = useRouter();
  const me = useMe();
  const t = useT('problem');
  return (
    <Screen back>
      <EmptyState
        title={t('missing.title')}
        body={t('missing.body')}
        action={<Button label={t('missing.rides')} onPress={() => router.replace(me?.mode === 'driver' ? '/drive/earnings' : '/rides')} />}
      />
    </Screen>
  );
}
