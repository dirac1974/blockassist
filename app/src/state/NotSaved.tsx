import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useT } from '@/i18n';
import { Button, Notice, Text, space, useTheme } from '@/ui';
import { useNotSaved } from './hooks';
import { TownNotice } from './TownNotice';

/** For the root layout, above every page: what is wrong with the phone or with what is behind the app. */
export const NotSaved = () => <><TownNotice /><SavingFails /></>;

/** Closed by the person, it comes back only if saving works in between and then fails again. */
function SavingFails() {
  const t = useT('common');
  const { height } = useTheme();
  const failing = useNotSaved();
  const [closed, setClosed] = useState(false);
  useEffect(() => { if (!failing) setClosed(false); }, [failing]);
  if (!failing || closed) return null;
  return (
    // With large text the notice is taller than a phone: it scrolls, so the page below stays usable.
    <View role="region" aria-label={t('notSaved.title')} style={{ maxHeight: height * 0.45 }}>
      <ScrollView contentContainerStyle={{ padding: space.md }}>
        <Notice live kind="warn" title={t('notSaved.title')}>
          <Text variant="small">{t('notSaved.body')}</Text>
          <Button kind="quiet" label={t('nav.close')} onPress={() => setClosed(true)} />
        </Notice>
      </ScrollView>
    </View>
  );
}
