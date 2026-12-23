import { router } from 'expo-router';
import { useT } from '@/i18n';
import { Button, Screen, Text } from '@/ui';

export default function NotFound() {
  const t = useT('common');
  return (
    <Screen title={t('lost.title')} footer={<Button label={t('lost.home')} onPress={() => router.replace('/')} />}>
      <Text>{t('lost.body')}</Text>
    </Screen>
  );
}
