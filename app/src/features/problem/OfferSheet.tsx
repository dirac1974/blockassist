import { useState } from 'react';
import { formatUsd, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button, ChoiceGroup, Sheet, type ChoiceOption } from '@/ui';
import { amountsToOffer, nameOf, otherSide } from './sides';

interface Props { ride: Ride; role: Role; open: boolean; busy: boolean; onClose: () => void; onSend: (cents: number) => void }

export function OfferSheet({ ride, role, open, busy, onClose, onSend }: Props) {
  const t = useT('problem');
  const [picked, setPicked] = useState<number | null>(null);
  const name = nameOf(ride, otherSide(role), t);
  const options = amountsToOffer(ride, role).map(({ cents, middle, bps }): ChoiceOption<number> => ({
    value: cents,
    label: middle ? t('offer.middle') : cents === 0 && role === 'rider' ? t('offer.nothingRider', { name }) : t(`share.${bps as 0 | 2500 | 5000 | 7500 | 10000}`),
    detail: role === 'driver' ? t('flow.fair.youKeep', { amount: formatUsd(ride.quote.totalCents - cents) }) : undefined,
    amount: formatUsd(cents),
  }));
  const valid = options.some((o) => o.value === picked) ? picked : null;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={role === 'rider' ? t('offer.titleRider') : t('offer.titleDriver')}
      closeLabel={t('offer.cancel')}
      footer={<Button label={t('offer.send', { name })} loading={busy} disabledReason={valid === null ? t('offer.pick') : null} onPress={() => onSend(valid!)} />}
    >
      <ChoiceGroup label={role === 'rider' ? t('offer.titleRider') : t('offer.titleDriver')} showLabel={false} options={options} value={valid} onChange={setPicked} />
    </Sheet>
  );
}
