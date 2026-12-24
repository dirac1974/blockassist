import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useT } from '@/i18n';
import { Button, Notice, Text, space, useTheme } from '@/ui';
import { switchTo } from './mode';
import { useServices } from './ServicesProvider';
import { townOf, useStartingAgain, useTownTrouble } from './town';

/** Above every page while the test program on this computer is gone, new or wrong. It offers a way out and never takes it by itself. */
export function TownNotice() {
  const t = useT('town');
  const { height } = useTheme();
  const services = useServices();
  const trouble = useTownTrouble();
  const beginning = useStartingAgain();
  const [leaving, setLeaving] = useState(false);
  if (!trouble) return null;
  const leave = () => {
    setLeaving(true);
    switchTo('practice').catch(() => setLeaving(false));
  };
  return (
    <View role="region" aria-label={t(`${trouble}.title`)} style={{ maxHeight: height * 0.45 }}>
      <ScrollView contentContainerStyle={{ padding: space.md }}>
        <Notice live kind="warn" title={t(`${trouble}.title`)}>
          <View style={{ gap: space.sm }}>
            <Text variant="small">{t(`${trouble}.body`)}</Text>
            {trouble === 'restarted' ? <Button label={t('restarted.begin')} loading={beginning} onPress={() => townOf(services)?.startAgain()} /> : null}
            <Button kind="quiet" label={t('switch.off')} loading={leaving} onPress={leave} />
          </View>
        </Notice>
      </ScrollView>
    </View>
  );
}
