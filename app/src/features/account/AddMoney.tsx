import { useState } from 'react';
import { formatUsd } from '@blockassist/core';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { Button, ChoiceGroup, Sheet, Text, announce } from '@/ui';
import { amounts } from './moneyLines';
import { SaveFailedNotice, useSave } from './saving';

/** Practice money, in round amounts. `missing`: what a ride still needs, so that every choice here is enough for it. */
export function AddMoney({ missing = 0, onClose }: { missing?: number; onClose: () => void }) {
  const t = useT('account');
  const common = useT('common');
  const { money } = useServices();
  const [choices] = useState(() => amounts(missing));
  const [cents, setCents] = useState(choices[0]!);
  const [adding, setAdding] = useState(false);
  const { save, failed } = useSave();
  const add = async () => {
    setAdding(true);
    const added = await save(() => money.add(cents));
    setAdding(false);
    if (!added) return;
    announce(t('balance.addDone', { amount: formatUsd(cents) }));
    onClose();
  };
  return (
    <Sheet
      open onClose={onClose} title={t('balance.add')} closeLabel={common('action.cancel')}
      footer={<Button label={t('balance.addYes', { amount: formatUsd(cents) })} loading={adding} onPress={() => void add()} />}
    >
      <Text>{t('balance.practice')}</Text>
      <ChoiceGroup label={t('balance.howMuch')} value={cents} onChange={setCents} options={choices.map((value) => ({ value, label: formatUsd(value) }))} />
      {failed ? <SaveFailedNotice /> : null}
    </Sheet>
  );
}
