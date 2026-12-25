import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useT } from '@/i18n';
import { fitSign, SIGN_TRACK } from './signFit';
import { useTheme } from './theme';
import { motion } from './tokens';

const seen = new Set<string>();

export interface MatchSignProps {
  word: string;
  size?: 'hero' | 'inline'; // inline sits in receipts and lists
  /** Of the hero sign, where the page is short on room: 72 and up. Below 120 the bolts move to the sides. */
  height?: number;
  /** The sign turns over once, the first time this id appears (use the ride id). Leave out for no motion. */
  flipId?: string;
  label?: string; // what screen readers say; default "Your sign word is HERON"
}

/** The street-sign plate that rider and driver both see. */
export function MatchSign({ word, size = 'hero', height: wanted, flipId, label }: MatchSignProps) {
  const { c, font, fontsLoaded, signShift, reducedMotion, width: windowWidth, wide } = useTheme();
  const t = useT('common');
  const hero = size === 'hero';
  const [width, setWidth] = useState(hero ? Math.min(windowWidth, wide ? 460 : 560) - 40 : 176);
  const height = hero ? wanted ?? Math.round(Math.min(180, Math.max(136, width * 0.44))) : 60;
  const flat = hero && height < 120;
  const inset = flat ? 6 : hero ? 8 : 4;
  const edge = flat ? 3 : hero ? 4 : 2;
  const bolt = hero ? 15 : 0;
  const corner = hero ? 16 : 9;
  const sideRoom = inset + edge + (flat ? bolt + 14 : hero ? 14 : 9);
  const text = word.toUpperCase();
  const room = (width - sideRoom * 2) * (fontsLoaded ? 1 : 0.85); // the phone's own type runs wider
  const fontSize = fitSign(text, { width: room, height: flat ? height - 2 * (inset + edge + 9) : hero ? height - 2 * (inset + edge + bolt + 14) : 25 });

  const [willFlip] = useState(() => Boolean(flipId) && hero && !reducedMotion && !seen.has(flipId!));
  const turn = useRef(new Animated.Value(willFlip ? 0 : 1)).current;
  useEffect(() => {
    if (flipId) seen.add(flipId);
    if (!willFlip) return;
    const animation = Animated.timing(turn, { toValue: 1, duration: motion.flip, delay: 160, easing: Easing.bezier(0.3, 0, 0.15, 1), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [flipId, turn, willFlip]);
  const tilt = { transform: [{ perspective: 900 }, { rotateX: turn.interpolate({ inputRange: [0, 1], outputRange: ['-180deg', '0deg'] }) }] };
  const face = turn.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [0, 0, 1, 1] });
  const back = turn.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [1, 1, 0, 0] });
  const middle = { left: '50%', marginLeft: -bolt / 2 } as const;
  const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: corner } as const;

  return (
    <View role="img" aria-label={label ?? t('sign.word', { word: text })} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={hero ? { alignSelf: 'stretch' } : { width: 176 }}>
      <Animated.View aria-hidden style={[{ height }, tilt]}>
        <Animated.View style={[fill, { backgroundColor: c.metal, opacity: back }]} />
        <Animated.View style={[fill, { backgroundColor: c.sign, opacity: face, padding: inset }]}>
          <View style={{ flex: 1, borderWidth: edge, borderColor: c.onSign, borderRadius: corner - inset + 2, alignItems: 'center', justifyContent: 'center' }}>
            <Animated.Text
              allowFontScaling={false}
              numberOfLines={1}
              style={[font('sign'), {
                color: c.onSign, fontSize, lineHeight: fontSize * 1.2, letterSpacing: fontSize * SIGN_TRACK, includeFontPadding: false,
                flexShrink: 0, // on a low plate the line is taller than the room; the letters are not
                marginTop: fontSize * signShift * 2, marginRight: -fontSize * SIGN_TRACK,
              }]}
            >
              {text}
            </Animated.Text>
          </View>
        </Animated.View>
        {bolt ? (
          <>
            <Bolt size={bolt} turn={24} style={flat ? { top: (height - bolt) / 2, left: inset + edge + 7 } : { ...middle, top: inset + edge + 7 }} />
            <Bolt size={bolt} turn={-38} style={flat ? { top: (height - bolt) / 2, right: inset + edge + 7 } : { ...middle, bottom: inset + edge + 7 }} />
          </>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** Drawn on both faces of the plate, so the bolts hold still while it turns. */
function Bolt({ size, turn, style }: { size: number; turn: number; style: ViewStyle }) {
  const { c } = useTheme();
  return (
    <View style={[{ position: 'absolute' }, style]}>
      <Svg width={size} height={size} viewBox="0 0 20 20">
        <Circle cx={10} cy={10} r={9.5} fill={c.metal} />
        <Path d="M4.5 10h11" stroke={c.metalDark} strokeWidth={3} strokeLinecap="round" transform={`rotate(${turn} 10 10)`} />
      </Svg>
    </View>
  );
}
