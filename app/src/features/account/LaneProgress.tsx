import { View } from 'react-native';
import { useT } from '@/i18n';
import { Text, space, useTheme } from '@/ui';

/** How far along the road: one lane mark per question. The words say the same, and stand alone where the page needs the room. */
export function LaneProgress({ step, total, plain = false }: { step: number; total: number; plain?: boolean }) {
  const { c } = useTheme();
  const t = useT('account');
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="smallBold" tone="soft">{t('welcome.step', { step, total })}</Text>
      {plain ? null : <View aria-hidden style={{ height: 20, borderRadius: 10, backgroundColor: c.ribbon, flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.lg }}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < step ? c.you : 'transparent', borderWidth: i < step ? 0 : 1.5, borderColor: c.metal }} />
        ))}
      </View>}
    </View>
  );
}
