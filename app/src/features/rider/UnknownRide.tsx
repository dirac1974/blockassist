import { useRouter } from 'expo-router';
import { SignInFirst } from '@/features/account/SignInFirst';
import { useT } from '@/i18n';
import { useSession } from '@/state';
import { Button, Screen, Text } from '@/ui';

export function UnknownRide() {
  const t = useT('rider');
  const router = useRouter();
  if (!useSession()) return <SignInFirst />;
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
