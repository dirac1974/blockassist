import { useRouter } from 'expo-router';
import { useState } from 'react';
import { choiceAmounts, formatUsd, type VoteChoice } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideError, type ReviewCase } from '@/ports';
import { useServices } from '@/state';
import { Button, ChoiceGroup, ConfirmDialog, Notice, Screen, Section, Text, type ChoiceOption } from '@/ui';

/** Five amounts from nothing to all, always in that order, and "I can't tell". Nothing is chosen beforehand. */
export function CaseAnswer({ item, onBack }: { item: ReviewCase; onBack: () => void }) {
  const t = useT('reviewer');
  const shares = useT('problem');
  const services = useServices();
  const router = useRouter();
  const [choice, setChoice] = useState<VoteChoice | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'full' | 'again' | null>(null);

  const amounts = choiceAmounts(item.fareCents);
  const nameOf = (bps: number) => shares(`share.${bps as 0 | 2500 | 5000 | 7500 | 10000}`);
  const options: ChoiceOption<VoteChoice>[] = [
    ...amounts.map((a) => ({
      value: a.bps as VoteChoice, label: nameOf(a.bps), amount: formatUsd(a.refundCents), detail: t('vote.driverGets', { amount: formatUsd(a.driverCents) }),
    })),
    { value: 'cannot_tell', label: t('vote.cannot'), detail: t('vote.cannotNote') },
  ];
  const picked = amounts.find((a) => a.bps === choice);

  async function send() {
    setBusy(true);
    try {
      await services.review.vote(item.id, choice!, null); // on success this page gives way to the next one
    } catch (error) {
      setFailed(error instanceof RideError && error.code === 'too_many_cases' ? 'full' : 'again');
      setSure(false);
      setBusy(false);
    }
  }

  if (failed === 'full') { // trying again cannot help before another case is done
    return (
      <Screen
        key="full" back={{ onPress: onBack }} title={t('vote.full')}
        footer={<Button label={t('vote.fullNext')} onPress={() => router.replace('/review')} />}
      >
        <Text>{t('vote.fullBody')}</Text>
        <Text>{t('vote.fullLater')}</Text>
      </Screen>
    );
  }

  return (
    <>
      <Screen
        back={{ onPress: onBack }}
        title={t('vote.title')}
        lead={t('vote.lead', { fare: formatUsd(item.fareCents) })}
        footer={<Button label={t('vote.send')} disabledReason={choice === null ? t('vote.pick') : null} onPress={() => setSure(true)} />}
      >
        {failed ? <Notice live kind="warn" title={t('vote.error')}>{t('vote.errorBody')}</Notice> : null}
        <ChoiceGroup label={t('vote.title')} showLabel={false} options={options} value={choice} onChange={setChoice} />
        <Section title={t('vote.seen')}>
          <Text>{t('vote.sealed')}</Text>
          <Text>{t('vote.after')}</Text>
          {services.practice ? <Text>{t('vote.simulated')}</Text> : null}
        </Section>
      </Screen>
      <ConfirmDialog
        open={sure}
        title={t('vote.confirm')}
        body={picked
          ? t('vote.confirmMoney', { answer: nameOf(picked.bps), rider: formatUsd(picked.refundCents), driver: formatUsd(picked.driverCents) })
          : t('vote.confirmBody', { answer: t('vote.cannot') })}
        confirmLabel={t('vote.yes')}
        cancelLabel={t('vote.no')}
        loading={busy}
        onConfirm={() => void send()}
        onClose={() => setSure(false)}
      />
    </>
  );
}
