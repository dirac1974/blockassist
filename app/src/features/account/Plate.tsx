import { useState } from 'react';
import { Text as NativeText, View } from 'react-native';
import { useTheme } from '@/ui';
import { fitSign, SIGN_TRACK } from '@/ui/signFit';

interface Props { text: string; tone?: 'sign' | 'you'; height: number; width?: number; biggest?: number; label?: string }

/** A plain street-sign plate without the meaning of the match sign: names, and small pictures of what the app shows. */
export function Plate({ text, tone = 'sign', height, width, biggest = Infinity, label }: Props) {
  const { c, font, fontsLoaded, signShift } = useTheme();
  const [measured, setMeasured] = useState(width ?? 320);
  const inset = height > 80 ? 7 : 4;
  const edge = height > 80 ? 4 : 2;
  const [fill, ink] = tone === 'you' ? [c.you, c.onYou] : [c.sign, c.onSign];
  const room = { width: ((width ?? measured) - 2 * (inset + edge + (height > 80 ? 16 : 8))) * (fontsLoaded ? 1 : 0.85), height: height * 0.42 };
  const fontSize = Math.min(biggest, fitSign(text || ' ', room));
  return (
    <View
      {...(label ? { role: 'img' as const, 'aria-label': label } : { 'aria-hidden': true })}
      onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}
      style={{ width, height, padding: inset, borderRadius: height > 80 ? 16 : 9, backgroundColor: fill }}
    >
      <View aria-hidden style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: height > 80 ? 11 : 6, borderWidth: edge, borderColor: ink }}>
        <NativeText
          allowFontScaling={false}
          numberOfLines={1}
          style={[font('sign'), { color: ink, fontSize, lineHeight: fontSize * 1.2, letterSpacing: fontSize * SIGN_TRACK, marginTop: fontSize * signShift * 2, includeFontPadding: false }]}
        >
          {text}
        </NativeText>
      </View>
    </View>
  );
}
