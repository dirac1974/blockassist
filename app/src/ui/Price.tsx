import { View } from 'react-native';
import { formatUsd } from '@blockassist/core';
import { Text, type Tone } from './Text';

/** An amount in sign type. `hero` is the one price a page is about. */
export function Price({ cents, variant = 'inline', tone = 'ink', label }: { cents: number; variant?: 'hero' | 'inline'; tone?: Tone; label?: string }) {
  const words = formatUsd(cents);
  if (variant === 'inline') return <Text variant="amount" tone={tone} aria-label={label}>{words}</Text>;
  // Already four times body size: larger text settings would only push it off the page.
  return (
    <View role="img" aria-label={label ?? words}>
      <Text variant="hero" tone={tone} maxScale={1} aria-hidden style={{ marginLeft: -3 }}>{words}</Text>
    </View>
  );
}
