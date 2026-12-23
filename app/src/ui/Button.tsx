import { useId, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useT } from '@/i18n';
import { announce, useUnavailable } from './a11y';
import { Icon, type IconName } from './Icon';
import { Text, type Tone } from './Text';
import { useTheme } from './theme';
import { radius, size, space, type Colors } from './tokens';

export interface ButtonProps {
  label: string; // says what happens: "Book this ride"
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'quiet' | 'danger';
  icon?: IconName;
  loading?: boolean;
  /** Why it cannot be used yet. The button stays reachable and says this when pressed. */
  disabledReason?: string | null;
  hint?: string; // read after the label by screen readers
  testID?: string;
}

interface Look { fill?: keyof Colors; pressed: keyof Colors; edge?: keyof Colors; tone: Tone; icon: keyof Colors }
const LOOKS: Record<NonNullable<ButtonProps['kind']> | 'off', Look> = {
  primary: { fill: 'go', pressed: 'goPressed', edge: 'goEdge', tone: 'onGo', icon: 'onGo' },
  secondary: { fill: 'panel', pressed: 'tint', edge: 'goEdge', tone: 'go', icon: 'goText' },
  quiet: { pressed: 'tint', tone: 'ink', icon: 'ink' },
  danger: { fill: 'danger', pressed: 'dangerPressed', edge: 'dangerEdge', tone: 'onDanger', icon: 'onDanger' },
  off: { fill: 'off', pressed: 'off', edge: 'line', tone: 'soft', icon: 'soft' },
};

export function Button({ label, onPress, kind = 'primary', icon, loading = false, disabledReason, hint, testID }: ButtonProps) {
  const { c } = useTheme();
  const t = useT('common');
  const reasonId = useId();
  const [hover, setHover] = useState(false);
  const off = Boolean(disabledReason);
  const unavailable = useUnavailable(off || loading);
  const look = LOOKS[off ? 'off' : kind];

  return (
    <View style={{ gap: space.sm }}>
      <Pressable
        role="button"
        testID={testID}
        aria-label={loading ? `${label}. ${t('state.oneMoment')}` : label}
        accessibilityHint={hint}
        aria-busy={loading}
        {...unavailable}
        {...(off ? { 'aria-describedby': reasonId } : null)}
        onPress={() => {
          if (loading) return;
          if (off) announce(disabledReason!, { urgent: true });
          else onPress();
        }}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        style={({ pressed }) => ({
          minHeight: kind === 'quiet' ? size.target : size.main,
          paddingVertical: space.md,
          paddingHorizontal: space.xl,
          borderRadius: radius.control,
          borderWidth: look.edge ? 2 : 0,
          borderColor: look.edge ? c[look.edge] : undefined,
          backgroundColor: pressed || (hover && !off) ? c[look.pressed] : look.fill ? c[look.fill] : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, maxWidth: '100%' }}>
          {loading ? <ActivityIndicator color={c[look.icon]} aria-hidden /> : icon ? <Icon name={icon} color={look.icon} size={26} /> : null}
          <Text variant="button" tone={look.tone} align="center" style={[{ flexShrink: 1 }, kind === 'quiet' && !off ? { textDecorationLine: 'underline' } : null]}>
            {label}
          </Text>
        </View>
      </Pressable>
      {off ? <Text id={reasonId} variant="small" tone="soft" align="center">{disabledReason}</Text> : null}
    </View>
  );
}
