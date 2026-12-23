import { View } from 'react-native';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { Button, Text, radius, space, useTheme } from '@/ui';

/** Practice only: jumps to the next thing that happens on this ride. Shows nothing with real people. */
export function SkipWait({ rideId }: { rideId: string }) {
  const { practice } = useServices();
  const { c } = useTheme();
  const t = useT('problem');
  if (!practice) return null;
  return (
    <View style={{ gap: space.md, padding: space.lg, borderRadius: radius.control, borderWidth: 2, borderStyle: 'dashed', borderColor: c.line }}>
      <Text variant="small"><Text variant="smallBold">{`${t('skip.title')}. `}</Text>{t('skip.body')}</Text>
      <Button kind="secondary" icon="skip" label={t('skip.button')} onPress={() => practice.skipToNextDeadline(rideId)} />
    </View>
  );
}
