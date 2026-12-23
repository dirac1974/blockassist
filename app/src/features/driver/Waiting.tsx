import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useServices } from '@/state';
import { Busy, Button, Notice, Screen, Text } from '@/ui';
import { FooterNote, useMapPadding } from './parts';
import { useTry } from './useTry';

/** `after`: what became of the offer that was just here. */
export function Waiting({ after }: { after: 'declined' | 'missed' | null }) {
  const t = useT('driver');
  const { driver } = useServices();
  const { busy, error, run } = useTry();
  return (
    <Screen
      title={t('waiting.title')}
      map={<RideMap accessibilityLabel={t('waiting.map')} padding={useMapPadding()} />}
      footer={<><FooterNote error={error} /><Button kind="secondary" label={t('waiting.stop')} loading={busy} onPress={() => void run(() => driver.setOnline(false))} /></>}
    >
      <Busy label={t('waiting.busy')} />
      {after ? <Notice live title={t(`waiting.${after}`)}>{t(`waiting.${after}Body`)}</Notice> : <Text>{t('waiting.keepOpen')}</Text>}
    </Screen>
  );
}
