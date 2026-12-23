import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useT } from '@/i18n';
import { Text, radius, space, useTheme } from '@/ui';

const SIZE = 320;
const EDGE = 44;

/** The shape of the ride only: no streets, no names, no north. */
export function RouteSketch({ points }: { points: readonly { x: number; y: number }[] }) {
  const { c } = useTheme();
  const t = useT('reviewer');
  if (points.length < 2) return <Text>{t('read.noSketch')}</Text>;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  // Crop the empty bands of a long, thin route so the line stays large.
  const wide = Math.max(...xs) - Math.min(...xs) || 1;
  const high = Math.max(...ys) - Math.min(...ys);
  const scale = Math.min((SIZE - EDGE * 2) / wide, (200 - EDGE) / (high || 0.01));
  const height = Math.max(110, high * scale + EDGE * 2);
  const left = (SIZE - wide * scale) / 2;
  const at = points.map((p) => ({ x: left + (p.x - Math.min(...xs)) * scale, y: (height - high * scale) / 2 + (p.y - Math.min(...ys)) * scale }));
  const line = at.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  const end = at.at(-1)!;
  const before = at.at(-2)!;
  const turn = (Math.atan2(end.y - before.y, end.x - before.x) * 180) / Math.PI;
  return (
    <View style={{ gap: space.sm }}>
      <View role="img" aria-label={t('read.sketchAlt')} style={{ borderRadius: radius.control, borderWidth: 2, borderColor: c.line, backgroundColor: c.land, overflow: 'hidden' }}>
        <Svg width="100%" style={{ aspectRatio: SIZE / height }} viewBox={`0 0 ${SIZE} ${height}`} aria-hidden>
          <Path d={line} fill="none" stroke={c.panel} strokeWidth={15} strokeLinecap="round" strokeLinejoin="round" />
          <Path d={line} fill="none" stroke={c.route} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={at[0]!.x} cy={at[0]!.y} r={10} fill={c.panel} stroke={c.route} strokeWidth={6} />
          <Path d="M-6 -15L16 0L-6 15z" fill={c.route} stroke={c.panel} strokeWidth={3} strokeLinejoin="round" transform={`translate(${end.x} ${end.y}) rotate(${turn})`} />
        </Svg>
      </View>
      <Text variant="small" tone="soft">{t('read.sketchNote')}</Text>
    </View>
  );
}
