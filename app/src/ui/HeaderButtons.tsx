import { useRouter, type Href } from 'expo-router';
import { Pressable, type PressableProps } from 'react-native';
import { useT } from '@/i18n';
import { Icon, type IconName } from './Icon';
import { PressLink } from './PressLink';
import { Text, type Tone } from './Text';
import { useTheme } from './theme';
import { radius, size, space, type Colors } from './tokens';

interface PillLook { label: string; icon: IconName; tone: Tone; color: keyof Colors; edge: keyof Colors; end?: boolean }
type PillProps = PillLook & ({ to: Href; onPress?: never } | { onPress: () => void; to?: never });

function Pill({ label, icon, onPress, to, tone, color, edge, end = false }: PillProps) {
  const { c } = useTheme();
  const look: PressableProps = {
    style: ({ pressed }) => ({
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
    }),
    children: <><Icon name={icon} color={color} size={26} /><Text variant="bodyBold" tone={tone} maxScale={1.6}>{label}</Text></>,
  };
  return to ? <PressLink to={to} {...look} /> : <Pressable role="button" onPress={onPress} {...look} />;
}

/** Goes back one page; opened from a link with nothing behind it, goes to `to`. */
export function BackButton({ label, to = '/', onPress }: { label?: string; to?: Href; onPress?: () => void }) {
  const t = useT('common');
  const router = useRouter();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace(to));
  return <Pill label={label ?? t('nav.back')} icon="back" onPress={onPress ?? goBack} tone="ink" color="ink" edge="line" />;
}

export function HelpButton({ to = '/help' }: { to?: Href }) {
  const t = useT('common');
  return <Pill to={to} label={t('nav.help')} icon="help" tone="danger" color="dangerText" edge="dangerEdge" end />;
}
