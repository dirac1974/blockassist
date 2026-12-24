import { useT } from '@/i18n';
import { useMoney, useServices } from '@/state';
import { Button, Notice, Text } from '@/ui';
import { SaveFailed, useSave } from './saving';

/** On both pages that show money or its number, until the person has read it on one of them. */
export function NewKey() {
  const t = useT('account');
  const { money } = useServices();
  const { newKey } = useMoney();
  const { save, failed, forget } = useSave();
  if (!newKey) return null;
  return (
    <Notice title={t('balance.newKey')}>
      <Text variant="small">{t('balance.newKeyWhy')}</Text>
      <Button kind="secondary" label={t('balance.newKeyRead')} onPress={() => void save(() => money.newKeyRead())} />
      <SaveFailed open={failed} onClose={forget} />
    </Notice>
  );
}
