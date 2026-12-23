import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useT } from '@/i18n';
import { Text } from './Text';
import { useTheme } from './theme';
import { space } from './tokens';

interface Props { inset?: number; place: 'frame' | 'page' }

/** The practice label. The root layout holds it above every page; on a very low window it is the top of the page itself (`Screen` does that). */
export function PracticeRibbon({ inset = 0, place }: Props) {
  const { c, font, webScale, narrow, low, practice } = useTheme();
  const t = useT('common');
  const k = Math.min(webScale, 1.3);
  if (!practice || low !== (place === 'page')) return null;
  return (
    <View role="region" aria-label={t('practice.region')} style={{ backgroundColor: c.ribbon, paddingTop: inset }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.md }}>
        {narrow ? null : <Barricade />}
        <Text variant="smallBold" maxScale={1.3} style={[font('textBold'), { color: c.onRibbon, flexShrink: 1, lineHeight: 23 * k }]}>{t('practice.ribbon')}</Text>
      </View>
    </View>
  );
}

/** A road-work barricade: "this part of the road is not open yet". */
function Barricade() {
  const { c } = useTheme();
  return (
    <Svg style={{ flexShrink: 0 }} width={34} height={24} viewBox="0 0 34 24" aria-hidden>
      <Path d="M7 3v20M27 3v20" stroke={c.onRibbon} strokeWidth={2.5} strokeLinecap="round" />
      <Rect x={1} y={4} width={32} height={10} rx={2} fill={c.onRibbon} />
      <Path d="M5 14l6-10h5l-6 10zM15 14l6-10h5l-6 10zM25 14l6-10h1a1 1 0 0 1 1 1v3l-3.6 6z" fill={c.ribbon} />
    </Svg>
  );
}
