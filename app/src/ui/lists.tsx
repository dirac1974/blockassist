import { Children, Fragment, useState, type ReactNode } from 'react';
import { Pressable, View, type PressableProps } from 'react-native';
import type { Href } from 'expo-router';
import type { Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { Icon, type IconName } from './Icon';
import { PressLink } from './PressLink';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, size, space } from './tokens';

/** Rows with a rule between them. */
export function List({ children }: { children: ReactNode }) {
  const { c } = useTheme();
  const rows = Children.toArray(children);
  return (
    <View role="list">
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 ? <View aria-hidden style={{ height: 1, backgroundColor: c.line }} /> : null}
          <View role="listitem">{row}</View>
        </Fragment>
      ))}
    </View>
  );
}

/** `to` opens a page (a real link), `onPress` does something here (a button). Never both. */
type Goes = { to: Href; onPress?: never };
type Acts = { onPress: () => void; to?: never };

interface ListRowLook {
  title: string;
  detail?: string;
  icon?: IconName;
  value?: string; // short answer at the end: "English", "$14.20"
  testID?: string;
}
/** With neither `to` nor `onPress` it is only a fact. */
export type ListRowProps = ListRowLook & (Goes | Acts | { to?: Href; onPress?: never });

export function ListRow({ title, detail, icon, value, to, onPress, testID }: ListRowProps) {
  const { textScale } = useTheme();
  const stacked = textScale >= 1.5;
  const words = (
    <>
      {icon ? <Icon name={icon} color="goText" top={stacked ? 6 : 0} /> : null}
      <View style={{ flex: 1, flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: stacked ? space.xs : space.md }}>
        <View style={stacked ? undefined : { flex: 1 }}>
          <Text variant="bodyBold">{title}</Text>
          {detail ? <Text variant="small" tone="soft">{detail}</Text> : null}
        </View>
        {value ? <Text variant="body" tone="soft" style={{ flexShrink: 1 }}>{value}</Text> : null}
      </View>
    </>
  );
  return <RowFrame to={to} onPress={onPress} label={[title, value, detail].filter(Boolean).join(', ')} testID={testID}>{words}</RowFrame>;
}

interface PlaceRowLook {
  place: Pick<Place, 'name' | 'detail' | 'kind'>;
  minutes?: number;
  /** Green guide sign for the one place people go most: Home. At most one on a page. */
  sign?: boolean;
  testID?: string;
}
export type PlaceRowProps = PlaceRowLook & (Goes | Acts);

const KIND_ICON: Record<Place['kind'], IconName> = {
  home: 'home', saved: 'star', medical: 'medical', shop: 'shop', airport: 'airport', fun: 'fun', food: 'food', worship: 'worship', address: 'pin', pin: 'pin',
};

/** Set like a highway guide sign: where on the left, how far on the right. */
export function PlaceRow({ place, minutes, to, onPress, sign = false, testID }: PlaceRowProps) {
  const { textScale } = useTheme();
  const t = useT('common');
  const stacked = textScale >= 1.5;
  const tone = sign ? 'onGo' : 'ink';
  const time = minutes === undefined ? null : (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs }}>
      <Text variant={sign ? 'placeBig' : 'place'} tone={tone}>{minutes}</Text>
      <Text variant="small" tone={sign ? 'onGo' : 'soft'}>{t('time.min')}</Text>
    </View>
  );
  const label = [place.name, place.detail, minutes === undefined ? null : t('time.minutes', { count: minutes })].filter(Boolean).join(', ');
  return (
    <RowFrame to={to} onPress={onPress} label={label} testID={testID} sign={sign} minHeight={sign ? 92 : 80}>
      <Icon name={KIND_ICON[place.kind]} color={sign ? 'onGo' : 'goText'} size={sign ? 32 : 28} top={stacked ? 8 : 0} />
      <View style={{ flex: 1, flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: stacked ? space.xs : space.md }}>
        <View style={stacked ? undefined : { flex: 1 }}>
          <Text variant={sign ? 'placeBig' : 'place'} tone={tone}>{place.name}</Text>
          {place.detail ? <Text variant="small" tone={sign ? 'onGo' : 'soft'}>{place.detail}</Text> : null}
        </View>
        {time}
      </View>
    </RowFrame>
  );
}

interface FrameProps { to?: Href; onPress?: () => void; label: string; children: ReactNode; sign?: boolean; minHeight?: number; testID?: string }

function RowFrame({ to, onPress, label, children, sign = false, minHeight = size.main, testID }: FrameProps) {
  const { c, textScale } = useTheme();
  const [hover, setHover] = useState(false);
  const base = {
    minHeight,
    flexDirection: 'row' as const,
    alignItems: textScale >= 1.5 ? 'flex-start' as const : 'center' as const,
    gap: space.lg,
    paddingVertical: space.md,
    paddingHorizontal: sign ? space.lg : space.sm,
    marginHorizontal: sign ? 0 : -space.sm,
    borderRadius: radius.control,
  };
  if (!to && !onPress) return <View testID={testID} style={base}>{children}</View>;
  const look: PressableProps = {
    // Browsers read the words in the row itself, which must match what people see and say aloud.
    'aria-label': isWeb ? undefined : label,
    testID,
    onHoverIn: () => setHover(true),
    onHoverOut: () => setHover(false),
    style: ({ pressed }) => [
      base,
      sign
        ? { backgroundColor: pressed || hover ? c.goPressed : c.go, borderWidth: 2, borderColor: c.goEdge }
        : { backgroundColor: pressed || hover ? c.tint : 'transparent' },
    ],
    children: (
      <>
        {children}
        {/* The same arrow on every row that can be pressed, and on no other. */}
        <View style={{ marginLeft: -space.sm, marginRight: -6, alignSelf: 'center' }}><Icon name="next" color={sign ? 'onGo' : 'soft'} size={24} /></View>
      </>
    ),
  };
  return to ? <PressLink to={to} {...look} /> : <Pressable role="button" onPress={onPress} {...look} />;
}

export interface FactRowProps { label: string; value: string; strong?: boolean; money?: boolean }

/** One line of a receipt or summary: what, then how much. */
export function FactRow({ label, value, strong = false, money = false }: FactRowProps) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: space.lg, paddingVertical: space.sm }}>
      <Text variant={strong ? 'bodyBold' : 'body'} style={{ flexShrink: 1 }}>{label}</Text>
      <Text variant={money ? (strong ? 'amount' : 'amountSmall') : strong ? 'bodyBold' : 'body'}>{value}</Text>
    </View>
  );
}
