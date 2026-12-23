import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, View } from 'react-native';
import { useT } from '@/i18n';
import { Text } from './Text';
import { useTheme } from './theme';
import { radius, space } from './tokens';

/** Waiting, in words. Say what is happening: "Looking for a driver". */
export function Busy({ label, detail }: { label: string; detail?: string }) {
  const { c } = useTheme();
  return (
    <View role="status" aria-live="polite" aria-busy style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg, minHeight: 56 }}>
      <ActivityIndicator size="large" color={c.goText} aria-hidden />
      <View style={{ flex: 1 }}>
        <Text variant="bodyBold">{label}</Text>
        {detail ? <Text variant="small" tone="soft">{detail}</Text> : null}
      </View>
    </View>
  );
}

/** Holds the place of rows that are still loading. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  const { c, reducedMotion } = useTheme();
  const t = useT('common');
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reducedMotion) return;
    const half = (toValue: number) => Animated.timing(pulse, { toValue, duration: 800, useNativeDriver: false });
    const loop = Animated.loop(Animated.sequence([half(0.45), half(1)]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reducedMotion]);
  return (
    <View role="status" aria-label={t('state.loading')} aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <Animated.View key={i} style={{ height: 80, justifyContent: 'center', gap: 10, opacity: pulse }}>
          <View style={{ height: 22, width: `${62 - (i % 3) * 12}%`, borderRadius: radius.plate / 2, backgroundColor: c.off }} />
          <View style={{ height: 16, width: `${84 - (i % 2) * 20}%`, borderRadius: radius.plate / 2, backgroundColor: c.off }} />
        </Animated.View>
      ))}
    </View>
  );
}
