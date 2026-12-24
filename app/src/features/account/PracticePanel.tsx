import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useT } from '@/i18n';
import { useNextTrip, usePracticeSpeed, useServices } from '@/state';
import { TownQuestion, TownRow, useTownSwitch } from './TownSwitch';
import { ChoiceGroup, ConfirmDialog, List, ListRow, PracticeBox, Section, Sheet, Text } from '@/ui';

const SPEEDS = [1, 10, 60] as const;

export function PracticePanel() {
  const t = useT('account');
  const router = useRouter();
  const { account } = useServices();
  const speed = usePracticeSpeed();
  const next = useNextTrip();
  const [open, setOpen] = useState<'speed' | 'next' | 'reset' | 'town' | null>(null);
  const [erasing, setErasing] = useState(false);
  const way = useTownSwitch();
  if (!speed || !next) return null;

  const trips = [
    { value: 'smooth', label: t('practice.smooth'), detail: t('practice.smoothDetail') },
    { value: 'short', label: t('practice.short'), detail: t('practice.shortDetail') },
    { value: 'late', label: t('practice.late'), detail: t('practice.lateDetail') },
    { value: 'no_driver', label: t('practice.noDriver'), detail: t('practice.noDriverDetail') },
  ] as const;
  const startOver = async () => {
    setErasing(true);
    await account.reset();
    router.replace('/welcome');
  };

  return (
    <>
      <PracticeBox>
        <Section title={t('practice.title')} gap={0}>
          <List>
            <ListRow icon="skip" title={t('practice.speed')} detail={t(`practice.speed${speed.speed}`)} onPress={() => setOpen('speed')} />
            <ListRow icon="flag" title={t('practice.next')} detail={trips.find((trip) => trip.value === next.nextTrip)!.label} onPress={() => setOpen('next')} />
            <ListRow icon="refresh" title={t('practice.reset')} onPress={() => setOpen('reset')} />
            {way ? <TownRow way={way} onPress={() => setOpen('town')} /> : null}
          </List>
        </Section>
      </PracticeBox>
      <Sheet open={open === 'speed'} onClose={() => setOpen(null)} title={t('practice.speed')}>
        <ChoiceGroup
          label={t('practice.speed')} showLabel={false} value={speed.speed} onChange={speed.setSpeed}
          options={SPEEDS.map((value) => ({ value, label: t(`practice.speed${value}`), detail: value === 60 ? t('practice.speed60Detail') : undefined }))}
        />
      </Sheet>
      <Sheet open={open === 'next'} onClose={() => setOpen(null)} title={t('practice.next')}>
        <ChoiceGroup label={t('practice.next')} showLabel={false} value={next.nextTrip} onChange={next.setNextTrip} options={trips} />
        <Text variant="small" tone="soft">{t('practice.nextNote')}</Text>
      </Sheet>
      {way ? <TownQuestion way={way} open={open === 'town'} onClose={() => setOpen(null)} /> : null}
      <ConfirmDialog
        open={open === 'reset'} danger loading={erasing} title={t('practice.resetTitle')} body={`${t('practice.resetBody')} ${t('practice.resetKeeps')}`}
        confirmLabel={t('practice.resetYes')} cancelLabel={t('practice.resetNo')} onConfirm={() => void startOver()} onClose={() => setOpen(null)}
      />
    </>
  );
}
