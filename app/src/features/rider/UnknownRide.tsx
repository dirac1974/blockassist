import { useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { Button, Screen, Text } from '@/ui';

export function UnknownRide() {
  const t = useT('rider');
  const router = useRouter();
  return (
    <Screen
      title={t('unknown.title')}
      footer={(
        <>
          <Button label={t('off.start')} onPress={() => router.dismissTo('/')} />
          <Button kind="secondary" label={t('unknown.rides')} onPress={() => router.dismissTo('/rides')} />
        </>
      )}
    >
      <Text>{t('unknown.body')}</Text>
    </Screen>
  );
}
