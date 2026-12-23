import { useRouter, type Href } from 'expo-router';
import { Pressable } from 'react-native';
import { useT } from '@/i18n';
import { Icon, type IconName } from './Icon';
import { Text, type Tone } from './Text';
import { useTheme } from './theme';
import { radius, size, space, type Colors } from './tokens';

interface PillProps { label: string; icon: IconName; onPress: () => void; role: 'button' | 'link'; tone: Tone; color: keyof Colors; edge: keyof Colors; end?: boolean }

function Pill({ label, icon, onPress, role, tone, color, edge, end = false }: PillProps) {
  const { c } = useTheme();
  return (
    <Pressable
      role={role}
      onPress={onPress}
      style={({ pressed }) => ({
        marginLeft: end ? 'auto' : undefined,
        minHeight: size.target,
        minWidth: size.target,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        paddingLeft: space.md,
        paddingRight: space.lg,
        borderRadius: radius.control,
        borderWidth: 2,
        borderColor: c[edge],
        backgroundColor: pressed ? c.tint : c.panel,
      })}
    >
      <Icon name={icon} color={color} size={26} />
      <Text variant="bodyBold" tone={tone} maxScale={1.6}>{label}</Text>
    </Pressable>
  );
}

/** Goes back one page; opened from a link with nothing behind it, goes to `to`. */
export function BackButton({ label, to = '/', onPress }: { label?: string; to?: Href; onPress?: () => void }) {
  const t = useT('common');
  const router = useRouter();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(to));
  return <Pill role="button" label={label ?? t('nav.back')} icon="back" onPress={onPress ?? goBack} tone="ink" color="ink" edge="line" />;
}

export function HelpButton({ to = '/help' }: { to?: Href }) {
  const t = useT('common');
  const router = useRouter();
  return <Pill role="link" label={t('nav.help')} icon="help" onPress={() => router.push(to)} tone="danger" color="dangerText" edge="dangerEdge" end />;
}
