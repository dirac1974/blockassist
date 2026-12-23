import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useEarnings, useNow, useServices } from '@/state';
import { Button, Icon, ListRow, Price, Screen, Section, Text, space } from '@/ui';
import { today } from './money';
import { FooterNote, useMapPadding } from './parts';
import { PracticeBox } from './PracticeBox';
import { useTry } from './useTry';

export function Offline() {
  const t = useT('driver');
  const router = useRouter();
  const { driver, practice } = useServices();
  const { rides } = useEarnings();
  const { cents, count } = today(rides, useNow());
  const { busy, error, run } = useTry();
  return (
    <Screen
      title={t('offline.title')}
      mapSize="small"
      map={<RideMap accessibilityLabel={t('waiting.map')} padding={useMapPadding()} />}
      footer={<><FooterNote error={error} /><Button label={t('offline.go')} loading={busy} onPress={() => void run(() => driver.setOnline(true))} /></>}
    >
      {count > 0 ? (
        <View>
          <Text variant="heading" heading={2}>{t('offline.today')}</Text>
          <Price variant="hero" cents={cents} />
          <Text tone="soft">{t('offline.rides', { count })}</Text>
        </View>
      ) : (
        <Section title={t('offline.next')}>
          {(['offline.one', 'offline.two', 'offline.three'] as const).map((key) => (
            <View key={key} style={{ flexDirection: 'row', gap: space.md }}>
              <Icon name="check" color="goText" />
              <Text style={{ flexShrink: 1 }}>{t(key)}</Text>
            </View>
          ))}
        </Section>
      )}
      {practice ? <PracticeBox><Text variant="small">{t('offline.practice')}</Text></PracticeBox> : null}
      <ListRow icon="car" title={t('offline.setup')} onPress={() => router.push('/drive-setup')} />
    </Screen>
  );
}
