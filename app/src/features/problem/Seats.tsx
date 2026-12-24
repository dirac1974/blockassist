import { View } from 'react-native';
import { RULES, type Panel } from '@blockassist/core';
import { useT } from '@/i18n';
import { Icon, Text, radius, space, useTheme } from '@/ui';

/** Five places. A green sign is a neighbor who agreed to help; a dashed one is still free. Never anything about answers. */
export function Seats({ phase, count }: { phase: Panel['phase']; count: number }) {
  const { c } = useTheme();
  const t = useT('problem');
  const total = RULES.panel.seats;
  const words = phase === 'waiting' ? t('panel.notYet')
    : phase === 'seating' ? (count === 0 ? t('panel.asking') : t('panel.seats', { count, total }))
    : count === total ? t('panel.allHere', { total }) : t('panel.here', { count });
  return (
    <View style={{ gap: space.md }}>
      <View aria-hidden style={{ flexDirection: 'row', gap: space.sm }}>
        {Array.from({ length: total }, (_, i) => {
          const taken = i < count;
          return (
            <View
              key={i}
              style={{
                flex: 1, height: 60, borderRadius: radius.plate, alignItems: 'center', justifyContent: 'center',
                backgroundColor: taken ? c.sign : c.panel, borderWidth: 2, borderStyle: taken ? 'solid' : 'dashed', borderColor: taken ? c.goEdge : c.line,
              }}
            >
              <Icon name="user" color={taken ? 'onSign' : 'line'} size={30} />
            </View>
          );
        })}
      </View>
      <Text variant="bodyBold">{words}</Text>
    </View>
  );
}
