import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useT } from '@/i18n';
import { useUnavailable } from './a11y';
import { Plate } from './NumberPlates';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, size, space, type } from './tokens';

export interface PinPadProps {
  value: string;
  onChange: (digits: string) => void;
  onComplete?: (digits: string) => void; // all digits typed
  length?: number;
  disabled?: boolean; // while checking, or locked
  error?: string | null; // "That number did not match. 3 tries left." Gives way to the progress line once typing starts again.
}

const LINE = type.small.line;
/** The whole pad has to fit between the rider's words and the tab bar, on a small phone too. */
const ROOMY = { plate: 84, key: 68, between: space.md };
const SHORT = { plate: 56, key: size.target, between: space.sm };

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'erase'] as const;

/** The driver types the rider's four digits. Works from the pad and from a physical keyboard. */
export function PinPad({ value, onChange, onComplete, length = 4, disabled = false, error }: PinPadProps) {
  const t = useT('common');
  const { short, textScale } = useTheme();
  const fit = short ? SHORT : ROOMY;
  const press = (key: string) => {
    if (disabled) return;
    if (key === 'erase') { onChange(value.slice(0, -1)); return; }
    if (value.length >= length) return;
    const next = value + key;
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    if (!isWeb) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) latest.current(e.key);
      else if (e.key === 'Backspace') latest.current('erase');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const progress = value.length === 0 ? t('pin.empty') : t('pin.progress', { count: value.length, total: length });
  const showError = Boolean(error) && value.length === 0;
  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {Array.from({ length }, (_, i) => <Plate key={i} height={fit.plate} digit={value[i] ?? ''} state={value[i] ? 'filled' : i === value.length ? 'next' : 'empty'} />)}
      </View>
      {/* One message at a time in a slot with room for two lines, so the keys stay under the finger. */}
      <View style={{ minHeight: LINE * textScale * (textScale >= 1.5 ? 3 : 2), justifyContent: 'center' }}>
        <View role="status" aria-live="polite">{showError ? null : <Text variant="small" tone="soft" align="center">{progress}</Text>}</View>
        {showError ? <Text role="alert" variant="smallBold" tone="danger" align="center">{error}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: fit.between }}>
        {KEYS.map((key, i) => (key === ''
          ? <View key={i} style={{ flexBasis: '30%', flexGrow: 1 }} />
          : <Key key={i} name={key} label={key === 'erase' ? t('action.erase') : key} height={fit.key} disabled={disabled} onPress={() => press(key)} />))}
      </View>
    </View>
  );
}

function Key({ name, label, height, disabled, onPress }: { name: string; label: string; height: number; disabled: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const [hover, setHover] = useState(false);
  const unavailable = useUnavailable(disabled); // the native `disabled` would drop the focus while the number is checked
  return (
    <Pressable
      role="button"
      aria-label={name === 'erase' ? undefined : label}
      {...unavailable}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => ({
        flexBasis: '30%', flexGrow: 1, minHeight: height, borderRadius: radius.control, borderWidth: 2, borderColor: c.line,
        backgroundColor: disabled ? c.off : pressed || hover ? c.tint : c.panel, alignItems: 'center', justifyContent: 'center',
      })}
    >
      {name === 'erase' ? <Text variant="bodyBold" tone={disabled ? 'soft' : 'ink'} maxScale={1.4}>{label}</Text> : <Text variant="sign" tone={disabled ? 'soft' : 'ink'} maxScale={1.2} style={{ fontSize: 34 }}>{name}</Text>}
    </Pressable>
  );
}
