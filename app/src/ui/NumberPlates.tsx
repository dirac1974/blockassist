import { Text as NativeText, View } from 'react-native';
import { useT } from '@/i18n';
import { useTheme } from './theme';

/** The rider's number, one plate per digit. Screen readers say "4, 8, 2, 7", never "four thousand". */
export function NumberPlates({ digits, label, height }: { digits: string; label?: string; height?: number }) {
  const t = useT('common');
  return (
    <View role="img" aria-label={label ?? t('sign.number', { digits: [...digits].join(', ') })} style={{ flexDirection: 'row', gap: 10, maxWidth: 440 }}>
      {[...digits].map((digit, i) => <Plate key={i} digit={digit} height={height} />)}
    </View>
  );
}

export function Plate({ digit, state = 'filled', height = 104 }: { digit: string; state?: 'filled' | 'next' | 'empty'; height?: number }) {
  const { c, font, signShift } = useTheme();
  const fontSize = Math.round(height * 0.72);
  const filled = state === 'filled';
  return (
    <View
      aria-hidden
      style={{
        flex: 1, height, borderRadius: 12, padding: filled ? 5 : 0, backgroundColor: filled ? c.you : c.panel,
        borderWidth: filled ? 0 : state === 'next' ? 4 : 2, borderColor: state === 'next' ? c.ink : c.line,
      }}
    >
      <View style={{ flex: 1, borderRadius: 8, borderWidth: filled ? 2.5 : 0, borderColor: c.onYou, alignItems: 'center', justifyContent: 'center' }}>
        {/* Plates follow the page width, and the digits are already several times body size. */}
        <NativeText
          allowFontScaling={false}
          style={[font('sign'), { color: c.onYou, fontSize, lineHeight: fontSize * 1.2, includeFontPadding: false, marginTop: fontSize * signShift * 2 }]}
        >
          {digit}
        </NativeText>
      </View>
    </View>
  );
}
