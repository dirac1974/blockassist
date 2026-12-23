import { Pressable, View } from 'react-native';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { Icon, radius, size, space, Text, useTheme } from '@/ui';
import { usePlaceWords } from './places';

/** Where from and where to, each a button to change it. The dots are the ones on the map. */
export function TripEnds({ from, to, onFrom, onTo }: { from: Place; to: Place; onFrom: () => void; onTo: () => void }) {
  const t = useT('rider');
  const { c } = useTheme();
  const words = usePlaceWords();
  return (
    <View style={{ borderWidth: 2, borderColor: c.line, borderRadius: radius.control, overflow: 'hidden' }}>
      <End dot={c.you} name={t('price.fromPlace', { place: words(from).name })} detail={words(from).detail} onPress={onFrom} />
      <View aria-hidden style={{ height: 1, backgroundColor: c.line }} />
      <End dot={c.go} name={t('price.toPlace', { place: words(to).name })} detail={words(to).detail} onPress={onTo} />
    </View>
  );
}

function End({ dot, name, detail, onPress }: { dot: string; name: string; detail: string; onPress: () => void }) {
  const t = useT('rider');
  const { c, textScale, short } = useTheme();
  const stacked = textScale >= 1.3;
  const pencil = short && !stacked; // the word would push the address onto a third line
  return (
    <Pressable
      role="button" onPress={onPress}
      aria-label={pencil ? `${name}${detail ? `, ${detail}` : ''}. ${t('price.change')}` : undefined}
      style={({ pressed }) => ({
        minHeight: size.target, flexDirection: 'row', alignItems: stacked ? 'flex-start' : 'center', gap: space.md,
        paddingVertical: space.sm, paddingHorizontal: space.md, backgroundColor: pressed ? c.tint : c.panel,
      })}
    >
      <View aria-hidden style={{ width: 16, height: 16, borderRadius: 8, marginTop: stacked ? 10 : 0, backgroundColor: dot, borderWidth: 2, borderColor: c.ink }} />
      <View style={{ flex: 1, flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: stacked ? 0 : space.md }}>
        <Text variant="small" style={stacked ? undefined : { flex: 1 }}>
          <Text variant="smallBold">{name}</Text>{detail ? `, ${detail}` : ''}
        </Text>
        {pencil ? <Icon name="edit" color="goText" size={24} />
          : <Text variant="smallBold" tone="go" style={{ textDecorationLine: 'underline' }}>{t('price.change')}</Text>}
      </View>
    </Pressable>
  );
}
