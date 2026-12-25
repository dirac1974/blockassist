import { View } from 'react-native';
import { Text, space, useTheme } from '@/ui';
import { Plate } from './Plate';

/** What happens first, second, third. */
export function Steps({ steps }: { steps: readonly { title: string; detail: string }[] }) {
  const { textScale } = useTheme();
  return (
    <View role="list" style={{ gap: space.lg }}>
      {steps.map((step, i) => (
        <View key={step.title} role="listitem" style={{ flexDirection: textScale >= 1.5 ? 'column' : 'row', alignItems: 'flex-start', gap: space.lg }}>
          <Plate text={String(i + 1)} height={48} width={48} label={String(i + 1)} />
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: textScale >= 1.5 ? 'auto' : 0 }}>
            <Text variant="bodyBold">{step.title}</Text>
            <Text variant="small" tone="soft">{step.detail}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}
