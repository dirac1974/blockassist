import { Redirect } from 'expo-router';
import type { Needs } from '@blockassist/core';
import { useT } from '@/i18n';
import { useMe, useServices } from '@/state';
import { List, Notice, Screen, Text, ToggleRow, type IconName } from '@/ui';

const ROWS: { need: keyof Needs; icon: IconName }[] = [
  { need: 'wheelchair', icon: 'wheelchair' }, { need: 'walker', icon: 'walker' }, { need: 'doorHelp', icon: 'door' }, { need: 'serviceAnimal', icon: 'animal' },
];

export default function MyNeeds() {
  const t = useT('account');
  const me = useMe();
  const { account } = useServices();
  if (!me?.onboarded) return <Redirect href="/welcome" />;
  return (
    <Screen back={{ to: '/me' }} title={t('needs.title')} lead={t('needs.lead')}>
      <List>
        {ROWS.map(({ need, icon }) => (
          <ToggleRow
            key={need} testID={`need-${need}`} icon={icon} label={t(`needs.${need}`)} detail={t(`needs.${need}Detail`)} value={me.needs[need]}
            onChange={(on) => void account.update({ needs: { ...(account.me() ?? me).needs, [need]: on } })}
          />
        ))}
      </List>
      <Text variant="bodyBold">{t('needs.price')}</Text>
      <Notice title={t('needs.lawTitle')}>{t('needs.law')}</Notice>
    </Screen>
  );
}
