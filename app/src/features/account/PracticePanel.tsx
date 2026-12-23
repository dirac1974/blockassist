import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';
import { useT } from '@/i18n';
import { useNextTrip, usePracticeSpeed, useServices } from '@/state';
import { Button, ChoiceGroup, ConfirmDialog, List, ListRow, Section, Sheet, Text, radius, space, useTheme } from '@/ui';

const SPEEDS = [1, 10, 60] as const;

/** Fenced off like road work: these exist only while the app is in practice mode. */
export function PracticePanel() {
  const { c } = useTheme();
  const t = useT('account');
  const router = useRouter();
  const { account } = useServices();
  const speed = usePracticeSpeed();
  const next = useNextTrip();
  const [open, setOpen] = useState<'speed' | 'next' | 'reset' | null>(null);
  const [erasing, setErasing] = useState(false);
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
    <View style={{ borderWidth: 2, borderColor: c.ink, borderRadius: radius.control, overflow: 'hidden' }}>
      <Barrier />
      <View style={{ padding: space.lg, gap: space.md }}>
        <Section title={t('practice.title')} gap={space.xs}>
          <Text variant="small" tone="soft">{t('practice.lead')}</Text>
        </Section>
        <List>
          <ListRow icon="skip" title={t('practice.speed')} detail={t(`practice.speed${speed.speed}`)} role="button" onPress={() => setOpen('speed')} />
          <ListRow icon="flag" title={t('practice.next')} detail={trips.find((trip) => trip.value === next.nextTrip)!.label} role="button" onPress={() => setOpen('next')} />
          <ListRow icon="refresh" title={t('practice.reset')} role="button" onPress={() => setOpen('reset')} />
        </List>
      </View>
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
      <ConfirmDialog
        open={open === 'reset'} danger loading={erasing} title={t('practice.resetTitle')} body={`${t('practice.resetBody')} ${t('practice.resetKeeps')}`}
        confirmLabel={t('practice.resetYes')} cancelLabel={t('practice.resetNo')} onConfirm={() => void startOver()} onClose={() => setOpen(null)}
      />
    </View>
  );
}

function Barrier() {
  const { c } = useTheme();
  return (
    <Svg width="100%" height={16} aria-hidden>
      <Defs>
        <Pattern id="barrier" width={36} height={16} patternUnits="userSpaceOnUse">
          <Rect width={36} height={16} fill={c.onRibbon} />
          <Path d="M0 16L12 0H30L18 16Z" fill={c.ribbon} />
        </Pattern>
      </Defs>
      <Rect width="100%" height={16} fill="url(#barrier)" />
    </Svg>
  );
}
