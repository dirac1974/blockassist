import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useT } from '@/i18n';
import { Button, Notice, Text, space } from '@/ui';
import { useNotSaved } from './hooks';

/** For the root layout, above every page. Closed by the person, it comes back only if saving works in between and then fails again. */
export function NotSaved() {
  const t = useT('common');
  const failing = useNotSaved();
  const [closed, setClosed] = useState(false);
  useEffect(() => { if (!failing) setClosed(false); }, [failing]);
  if (!failing || closed) return null;
  return (
    <View style={{ padding: space.md }}>
      <Notice live kind="warn" title={t('notSaved.title')}>
        <Text variant="small">{t('notSaved.body')}</Text>
        <Button kind="quiet" label={t('nav.close')} onPress={() => setClosed(true)} />
      </Notice>
    </View>
  );
}
