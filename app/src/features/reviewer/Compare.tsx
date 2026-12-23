import { View } from 'react-native';
import { useT } from '@/i18n';
import type { ReviewCase } from '@/ports';
import { Text, space, useTheme } from '@/ui';

/** What was planned beside what happened. A real table, so screen readers can say which number is which. */
export function Compare({ item }: { item: ReviewCase }) {
  const { c, textScale } = useTheme();
  const t = useT('reviewer');
  const common = useT('common');
  const { planned, actual, pickupLateMinutes: late } = item;
  const time = (count: number) => common('time.minutes', { count });
  const far = (count: number) => common('distance.miles', { count });
  const rows = [
    { what: t('read.distance'), plan: far(planned.miles), real: far(actual.miles) },
    { what: t('read.time'), plan: time(planned.minutes), real: time(actual.minutes) },
    ...(late !== null && late > 0 ? [{ what: t('read.pickup'), plan: t('read.onTime'), real: t('read.late', { count: late }) }] : []),
  ];
  const stacked = textScale >= 1.5;
  if (stacked) {
    return (
      <View style={{ gap: space.lg }}>
        {rows.map((r) => (
          <View key={r.what}>
            <Text variant="bodyBold">{r.what}</Text>
            <Text>{`${t('read.planned')}: ${r.plan}`}</Text>
            <Text>{`${t('read.actual')}: ${r.real}`}</Text>
          </View>
        ))}
      </View>
    );
  }
  const row = { flexDirection: 'row', gap: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderColor: c.line } as const;
  return (
    <View role="table" aria-label={t('read.facts')}>
      <View role="row" style={row}>
        <View role="columnheader" style={{ flex: 1 }}><Text variant="small" tone="soft">{t('read.what')}</Text></View>
        <View role="columnheader" style={{ flex: 1.1 }}><Text variant="small" tone="soft">{t('read.planned')}</Text></View>
        <View role="columnheader" style={{ flex: 1.1 }}><Text variant="small" tone="soft">{t('read.actual')}</Text></View>
      </View>
      {rows.map((r) => (
        <View key={r.what} role="row" style={row}>
          <View role="rowheader" style={{ flex: 1 }}><Text>{r.what}</Text></View>
          <View role="cell" style={{ flex: 1.1 }}><Text>{r.plan}</Text></View>
          <View role="cell" style={{ flex: 1.1 }}><Text variant="bodyBold">{r.real}</Text></View>
        </View>
      ))}
    </View>
  );
}
