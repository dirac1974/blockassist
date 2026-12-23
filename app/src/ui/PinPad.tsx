import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useT } from '@/i18n';
import { Plate } from './NumberPlates';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, space } from './tokens';

export interface PinPadProps {
  value: string;
  onChange: (digits: string) => void;
  onComplete?: (digits: string) => void; // all digits typed
  length?: number;
  disabled?: boolean; // while checking, or locked
  error?: string | null; // "That number did not match. 3 tries left."
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'erase'] as const;

/** The driver types the rider's four digits. Works from the pad and from a physical keyboard. */
export function PinPad({ value, onChange, onComplete, length = 4, disabled = false, error }: PinPadProps) {
  const t = useT('common');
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
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {Array.from({ length }, (_, i) => <Plate key={i} height={84} digit={value[i] ?? ''} state={value[i] ? 'filled' : i === value.length ? 'next' : 'empty'} />)}
      </View>
      <Text role="status" aria-live="polite" variant="small" tone="soft" align="center">{progress}</Text>
      {error ? <Text role="alert" variant="bodyBold" tone="danger" align="center">{error}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {KEYS.map((key, i) => (key === ''
          ? <View key={i} style={{ flexBasis: '30%', flexGrow: 1 }} />
          : <Key key={i} name={key} label={key === 'erase' ? t('action.erase') : key} disabled={disabled} onPress={() => press(key)} />))}
      </View>
    </View>
  );
}

function Key({ name, label, disabled, onPress }: { name: string; label: string; disabled: boolean; onPress: () => void }) {
  const { c } = useTheme();
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      role="button"
      aria-label={name === 'erase' ? undefined : label}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => ({
        flexBasis: '30%', flexGrow: 1, minHeight: 68, borderRadius: radius.control, borderWidth: 2, borderColor: c.line,
        backgroundColor: disabled ? c.off : pressed || hover ? c.tint : c.panel, alignItems: 'center', justifyContent: 'center',
      })}
    >
      {name === 'erase' ? <Text variant="bodyBold" tone={disabled ? 'soft' : 'ink'} maxScale={1.4}>{label}</Text> : <Text variant="sign" tone={disabled ? 'soft' : 'ink'} maxScale={1.2} style={{ fontSize: 34 }}>{name}</Text>}
    </Pressable>
  );
}
