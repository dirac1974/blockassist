import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Text } from './Text';
import { useTheme } from './theme';
import { space } from './tokens';

/** Nothing here yet, and what to do about it. */
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: space.lg, paddingVertical: space.lg }}>
      <Svg width={112} height={112} viewBox="0 0 112 112" aria-hidden>
        <Path d="M56 14v92" stroke={c.line} strokeWidth={7} strokeLinecap="round" />
        <Path d="M30 107h52" stroke={c.line} strokeWidth={4} strokeLinecap="round" />
        <Rect x={6} y={22} width={100} height={38} rx={7} fill={c.sign} stroke={c.goEdge} strokeWidth={1.5} />
        <Rect x={10} y={26} width={92} height={30} rx={4} fill="none" stroke={c.onSign} strokeWidth={2.5} />
      </Svg>
      <View style={{ gap: space.sm }}>
        <Text variant="heading" heading={2}>{title}</Text>
        {body ? <Text tone="soft">{body}</Text> : null}
      </View>
      {action}
    </View>
  );
}
