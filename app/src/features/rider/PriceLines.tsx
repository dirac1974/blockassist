import { View } from 'react-native';
import { formatUsd, RULES, type FareQuote } from '@blockassist/core';
import { miles, minutes, useT } from '@/i18n';
import { FactRow, Notice, Sheet, Text } from '@/ui';
import type { Quoted } from './draft';

/** Every line of the price, adding up to the total. */
export function FareLines({ quote }: { quote: FareQuote }) {
  const t = useT('rider');
  const common = useT('common');
  const { perMileCents, perMinuteCents, minimumCents, maximumCents } = RULES.fare;
  const label = (kind: FareQuote['lines'][number]['kind']): string => {
    switch (kind) {
      case 'base': return t('line.base');
      case 'distance': return t('line.distance', { miles: common('distance.miles', { count: miles(quote.meters) }), rate: formatUsd(perMileCents) });
      case 'time': return t('line.time', { minutes: common('time.minutes', { count: minutes(quote.seconds) }), rate: formatUsd(perMinuteCents) });
      case 'minimum': return t('line.minimum', { amount: formatUsd(minimumCents, { short: true }) });
      case 'maximum': return t('line.maximum', { amount: formatUsd(maximumCents, { short: true }) });
      case 'rounding': return t('line.rounding');
    }
  };
  return (
    <View>
      {quote.lines.map(({ kind, cents }) => <FactRow key={kind} label={label(kind)} value={formatUsd(cents)} money />)}
      <FactRow label={t('line.total')} value={formatUsd(quote.totalCents)} money strong />
    </View>
  );
}

export function PriceLines({ open, quoted, onClose }: { open: boolean; quoted: Quoted; onClose: () => void }) {
  const t = useT('rider');
  return (
    <Sheet open={open} onClose={onClose} title={t('price.how')}>
      <FareLines quote={quoted.quote} />
      <Text variant="bodyBold">{t('price.whoGets')}</Text>
      <Text>{t('price.whoSet')}</Text>
      {quoted.route.source === 'estimate' ? <Notice title={t('price.fixed')}>{t('price.estimate')}</Notice> : null}
    </Sheet>
  );
}
