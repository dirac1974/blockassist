import { Pressable, View } from 'react-native';
import { useT } from '@/i18n';
import { usePracticeSpeed, useServices } from '@/state';
import { Icon, radius, size, space, Text, useTheme, type IconName } from '@/ui';

/** Set apart from the ride itself: nothing here exists outside practice mode. */
export function PracticeStrip({ rideId }: { rideId: string }) {
  const t = useT('rider');
  const { c, textScale } = useTheme();
  const { practice } = useServices();
  const pace = usePracticeSpeed();
  if (!practice || !pace) return null;
  const fast = pace.speed > 1;
  return (
    <View role="group" aria-label={t('practice.label')} style={{ gap: space.sm, paddingTop: space.lg, borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.line }}>
      <Text variant="small" tone="soft">{t('practice.label')}</Text>
      <View style={{ flexDirection: textScale >= 1.3 ? 'column' : 'row', gap: space.md }}>
        <Small icon="skip" label={t('practice.skip')} onPress={() => practice.skipToNextDeadline(rideId)} />
        <Small icon="clock" label={t(fast ? 'practice.normal' : 'practice.fast')} onPress={() => pace.setSpeed(fast ? 1 : 10)} />
      </View>
    </View>
  );
}

function Small({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { c, textScale } = useTheme();
  return (
    <Pressable
      role="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexGrow: 1, flexShrink: 1, flexBasis: textScale >= 1.3 ? 'auto' : 0, minHeight: size.target, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm,
        paddingHorizontal: space.sm, paddingVertical: space.sm, borderRadius: radius.control, borderWidth: 2, borderColor: c.line, backgroundColor: pressed ? c.tint : c.panel,
      })}
    >
      <Icon name={icon} size={22} />
      <Text variant="small" align="center" style={{ flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}
