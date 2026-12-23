import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import type { ReviewCase } from '@/ports';
import { useServices } from '@/state';
import { Button, ConfirmDialog, FactRow, Notice, Screen, Section, Text, radius, space, useTheme } from '@/ui';
import { Compare } from './Compare';
import { RouteSketch } from './RouteSketch';
import { sideOrder } from './sideOrder';
import { useKindName } from './useKindName';

/** What both people said and what the phones measured. Nothing here says what others think. */
export function CaseFacts({ item, onNext, onLeft }: { item: ReviewCase; onNext: () => void; onLeft: () => void }) {
  const t = useT('reviewer');
  const kindName = useKindName();
  const { review } = useServices();
  const [leaving, setLeaving] = useState<'know' | 'today' | null>(null);
  const [failed, setFailed] = useState(false);

  async function leave() {
    try {
      await review.recuse(item.id);
      onLeft();
    } catch {
      setLeaving(null);
      setFailed(true);
    }
  }

  return (
    <>
      <Screen back={{ to: '/review' }} title={t('read.title')} lead={t('read.lead')} footer={<Button label={t('read.next')} onPress={onNext} />}>
        {failed ? <Notice live kind="warn" title={t('vote.error')}>{t('vote.errorBody')}</Notice> : null}
        <View>
          <FactRow label={t('read.about')} value={kindName(item.kind)} strong />
          <FactRow label={t('read.when')} value={item.when} />
          <FactRow label={t('read.fare')} value={formatUsd(item.fareCents)} money />
          {item.askedCents === null ? null : <FactRow label={t('read.asked')} value={formatUsd(item.askedCents)} money />}
          {item.offeredCents === null ? null : <FactRow label={t('read.offered')} value={formatUsd(item.offeredCents)} money />}
        </View>
        <Section title={t('read.sides')}>
          {sideOrder(item.id).map((role) => <Statement key={role} role={role} text={item.statements[role]} />)}
          <Text variant="small" tone="soft">{t('read.order')}</Text>
        </Section>
        <Section title={t('read.facts')}>
          <Compare item={item} />
          <Text variant="small" tone="soft">{t('read.phones')}</Text>
        </Section>
        <Section title={t('read.sketch')}>
          <RouteSketch points={item.sketch} planned={item.plannedSketch} />
        </Section>
        <Section title={t('leave.title')}>
          <Text>{t('leave.body')}</Text>
          <Button kind="secondary" label={t('leave.know')} onPress={() => setLeaving('know')} />
          <Button kind="secondary" label={t('leave.today')} onPress={() => setLeaving('today')} />
        </Section>
      </Screen>
      <ConfirmDialog
        open={leaving !== null}
        title={leaving === 'know' ? t('leave.knowTitle') : t('leave.todayTitle')}
        body={leaving === 'know' ? t('leave.knowBody') : t('leave.todayBody')}
        confirmLabel={t('leave.yes')}
        cancelLabel={t('leave.no')}
        onConfirm={() => void leave()}
        onClose={() => setLeaving(null)}
      />
    </>
  );
}

function Statement({ role, text }: { role: Role; text: string | null }) {
  const { c } = useTheme();
  const t = useT('reviewer');
  return (
    <View style={{ gap: space.xs, minHeight: 150, padding: space.lg, borderRadius: radius.control, borderWidth: 2, borderColor: c.line }}>
      <Text variant="bodyBold">{role === 'rider' ? t('read.rider') : t('read.driver')}</Text>
      <Text tone={text ? 'ink' : 'soft'}>{text ?? t('read.silent')}</Text>
    </View>
  );
}
