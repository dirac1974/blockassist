import { View } from 'react-native';
import type { Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Icon, type IconName } from './Icon';
import { PressLink } from './PressLink';
import { Text } from './Text';
import { useTheme } from './theme';
import { size, space } from './tokens';

export const TAB_SETS = {
  rider: [
    { route: 'ride', path: '/ride', label: 'tab.ride', icon: 'navigate' },
    { route: 'rides/index', path: '/rides', label: 'tab.rides', icon: 'receipt' },
    { route: 'me/index', path: '/me', label: 'tab.me', icon: 'user' },
  ],
  driver: [
    { route: 'drive/index', path: '/drive', label: 'tab.drive', icon: 'car' },
    { route: 'drive/earnings', path: '/drive/earnings', label: 'tab.earnings', icon: 'money' },
    { route: 'me/index', path: '/me', label: 'tab.me', icon: 'user' },
  ],
} as const satisfies Record<Role, { route: string; path: string; label: string; icon: IconName }[]>;

export interface TabBarProps { mode: Role; current: string; bottomInset?: number; onHeight?: (height: number) => void }

export function TabBar({ mode, current, bottomInset = 0, onHeight }: TabBarProps) {
  const { c, wide, width, textScale, short, low } = useTheme();
  const t = useT('common');
  return (
    <View
      role="navigation"
      aria-label={t('nav.tabs')}
      onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}
      style={[
        { flexDirection: 'row', backgroundColor: c.panel, borderTopWidth: 1, borderTopColor: c.line, paddingBottom: bottomInset },
        wide && { position: 'absolute', left: 0, bottom: 0, width: size.dock, borderRightWidth: 1, borderRightColor: c.line },
      ]}
    >
      {TAB_SETS[mode].map(({ route, path, label, icon }) => {
        const here = route === current;
        return (
          <PressLink
            key={route}
            to={path}
            how="navigate"
            {...{ 'aria-current': here ? 'page' : undefined, dataSet: { focus: 'inside' } }}
            accessibilityState={{ selected: here }}
            style={({ pressed }) => ({
              // Long words at large text sizes get more of the width than short ones.
              flexGrow: 1, flexShrink: 1, flexBasis: textScale > 1.2 ? 'auto' : 0,
              flexDirection: low ? 'row' : 'column', minHeight: low ? size.target : short ? 64 : 72, alignItems: 'center', justifyContent: 'center', gap: low ? space.sm : 3, paddingHorizontal: space.xs, paddingVertical: short ? space.xs : space.sm,
              backgroundColor: pressed ? c.tint : 'transparent',
            })}
          >
            {here ? <View aria-hidden style={{ position: 'absolute', top: -1, left: 16, right: 16, height: 5, borderBottomLeftRadius: 4, borderBottomRightRadius: 4, backgroundColor: c.goText }} /> : null}
            {low && width < 480 ? null : <Icon name={icon} size={26} color={here ? 'goText' : 'soft'} stroke={here ? 2.8 : 2.2} />}
            <Text variant={here ? 'smallBold' : 'small'} tone={here ? 'go' : 'soft'} maxScale={1.6} align="center">{t(label)}</Text>
          </PressLink>
        );
      })}
    </View>
  );
}
