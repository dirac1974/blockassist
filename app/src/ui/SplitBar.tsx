import { View } from 'react-native';
import { formatUsd, splitFare, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Text } from './Text';
import { useTheme } from './theme';
import { space } from './tokens';

export interface SplitBarProps {
  fareCents: number;
  refundCents: number; // back to the rider; the driver gets the rest
  viewer: Role | null; // marigold marks the reader's own share; null for a neighbor reviewer
}

/** Who gets what of one fare. The amounts are in words above; the bar only shows the shares. */
export function SplitBar({ fareCents, refundCents, viewer }: SplitBarProps) {
  const { c, textScale } = useTheme();
  const t = useT('common');
  const { driverCents } = splitFare(fareCents, refundCents);
  const shares = [
    { who: 'rider' as const, cents: refundCents, label: viewer === 'rider' ? t('split.youRider') : t('split.rider') },
    { who: 'driver' as const, cents: driverCents, label: viewer === 'driver' ? t('split.youDriver') : t('split.driver') },
  ];
  const fill = (who: Role) => (who === viewer ? c.you : who === 'driver' ? c.go : c.metal);
  const stacked = textScale >= 1.5;
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: stacked ? 'column' : 'row', justifyContent: 'space-between', gap: space.md }}>
        {shares.map(({ who, cents, label }) => (
          <View key={who} style={{ flexShrink: 1, alignItems: who === 'driver' && !stacked ? 'flex-end' : 'flex-start' }}>
            <Text variant="small" tone="soft" align={who === 'driver' && !stacked ? 'right' : 'left'}>{label}</Text>
            <Text variant="place">{formatUsd(cents)}</Text>
          </View>
        ))}
      </View>
      <View aria-hidden style={{ height: 26, flexDirection: 'row', gap: 4 }}>
        {shares.filter((s) => s.cents > 0).map(({ who, cents }) => (
          <View key={who} style={{ flexGrow: cents, flexBasis: 0, minWidth: 14, borderRadius: 7, backgroundColor: fill(who), borderWidth: 2, borderColor: who === 'driver' && who !== viewer ? c.goEdge : c.ink }} />
        ))}
      </View>
    </View>
  );
}
