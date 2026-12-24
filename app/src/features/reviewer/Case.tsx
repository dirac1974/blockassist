import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useT } from '@/i18n';
import type { ReviewCase } from '@/ports';
import { useMe, useReviewCases } from '@/state';
import { Button, EmptyState, Screen } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';
import { CaseAnswer } from './CaseAnswer';
import { CaseFacts } from './CaseFacts';
import { CaseAfter } from './CaseAfter';

/** One case: read it, answer it, and later see what came of it. */
export default function Case() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useReviewCases().find((x) => x.id === id);
  const [left, setLeft] = useState(false);
  const me = useMe();
  if (!me?.onboarded) return <SignInFirst />;
  if (left) return <Closed left />;
  if (!found) return <Closed left={false} />;
  if (found.result || found.myVote !== null) return <CaseAfter item={found} />;
  return <Open key={found.id} item={found} onLeft={() => setLeft(true)} />;
}

function Open({ item, onLeft }: { item: ReviewCase; onLeft: () => void }) {
  const [answering, setAnswering] = useState(false);
  return answering
    ? <CaseAnswer key="answer" item={item} onBack={() => setAnswering(false)} />
    : <CaseFacts key="facts" item={item} onNext={() => setAnswering(true)} onLeft={onLeft} />;
}

function Closed({ left }: { left: boolean }) {
  const router = useRouter();
  const t = useT('reviewer');
  return (
    <Screen back={{ to: '/review' }}>
      <EmptyState
        title={left ? t('leave.done') : t('case.gone')}
        body={left ? t('leave.doneBody') : t('case.goneBody')}
        action={<Button label={t('case.toDesk')} onPress={() => router.replace('/review')} />}
      />
    </Screen>
  );
}
