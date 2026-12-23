import { View } from 'react-native';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';
import { useT } from '@/i18n';
import { Text, radius, space, useTheme } from '@/ui';
import { layoutSketch, pathOf, type Point } from './sketchLayout';

const DASHES = [13, 10];

/** The shape of the ride only: no streets, no names, no north. Both lines share one frame; where the car kept to the plan, its line covers the plan. */
export function RouteSketch({ points, planned = [] }: { points: readonly Point[]; planned?: readonly Point[] }) {
  const { c, font, textScale } = useTheme();
  const t = useT('reviewer');
  if (points.length < 2) return <Text>{t('read.noSketch')}</Text>;
  const asPlanned = pathOf(points) === pathOf(planned); // one line then, and words instead of a second one
  const both = planned.length >= 2 && !asPlanned;
  const letters = 19 * Math.min(1.4, Math.max(1, textScale));
  const words = [t('read.start'), t('read.end')] as const;
  const { width, height, driven, plan, start, tip, turn, labels } = layoutSketch(points, both ? planned : [], words, letters);
  const line = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <View style={{ gap: space.sm }}>
      <View role="img" aria-label={both ? t('read.sketchAltBoth') : t('read.sketchAlt')} style={{ borderRadius: radius.control, borderWidth: 2, borderColor: c.line, backgroundColor: c.land, overflow: 'hidden' }}>
        <Svg width="100%" style={{ aspectRatio: width / height }} viewBox={`0 0 ${width} ${height}`} aria-hidden>
          {both ? <Path {...line} d={pathOf(plan)} stroke={c.panel} strokeWidth={9} /> : null}
          {both ? <Path {...line} strokeLinecap="butt" d={pathOf(plan)} stroke={c.ink} strokeWidth={4} strokeDasharray={DASHES} /> : null}
          <Path {...line} d={pathOf(driven)} stroke={c.panel} strokeWidth={14} />
          <Path {...line} d={pathOf(driven)} stroke={c.route} strokeWidth={7} />
          <Circle cx={start.x} cy={start.y} r={9} fill={c.panel} stroke={c.route} strokeWidth={6} />
          <Path d="M0 0L-28 -15L-21 0L-28 15Z" fill={c.route} stroke={c.panel} strokeWidth={2.5} strokeLinejoin="round" transform={`translate(${tip.x} ${tip.y}) rotate(${turn})`} />
          {labels.map(({ text, x, y }) => {
            const word = { x, y, fontSize: letters, fontFamily: font('textBold').fontFamily, textAnchor: 'middle' } as const;
            return (
              <G key={text}>
                <SvgText {...word} fill={c.land} stroke={c.land} strokeWidth={5} strokeLinejoin="round">{text}</SvgText>
                <SvgText {...word} fill={c.ink}>{text}</SvgText>
              </G>
            );
          })}
        </Svg>
      </View>
      {both ? (
        <View style={{ gap: space.xs }}>
          <Key text={t('read.driven')} color={c.route} width={7} />
          <Key text={t('read.plannedWay')} color={c.ink} width={4} dashed />
        </View>
      ) : null}
      {asPlanned ? <Text>{t('read.asPlanned')}</Text> : null}
      <Text variant="small" tone="soft">{t('read.sketchNote')}</Text>
    </View>
  );
}

function Key({ text, color, width, dashed = false }: { text: string; color: string; width: number; dashed?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <Svg width={46} height={16} aria-hidden style={{ flexShrink: 0 }}>
        <Path d="M4 8H42" stroke={color} strokeWidth={width} strokeLinecap={dashed ? 'butt' : 'round'} strokeDasharray={dashed ? [10, 6] : undefined} />
      </Svg>
      <Text variant="small" style={{ flex: 1 }}>{text}</Text>
    </View>
  );
}
