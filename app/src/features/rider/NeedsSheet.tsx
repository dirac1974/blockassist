import type { ReactNode } from 'react';
import type { Needs } from '@blockassist/core';
import { useT } from '@/i18n';
import { List, Sheet, Text, ToggleRow, type IconName } from '@/ui';

const NEEDS = ['wheelchair', 'walker', 'doorHelp', 'serviceAnimal'] as const satisfies readonly (keyof Needs)[];
const ICON: Record<keyof Needs, IconName> = { wheelchair: 'wheelchair', walker: 'walker', doorHelp: 'door', serviceAnimal: 'animal' };

/** "Folding walker, help to the door", or null when nothing is needed. */
export function useNeedsWords(): (needs: Needs) => string | null {
  const t = useT('rider');
  return (needs) => {
    const names = NEEDS.filter((n) => needs[n]).map((n) => t(`need.${n}`));
    return names.length > 0 ? names.map((name, i) => (i === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1))).join(', ') : null;
  };
}

export function NeedsSheet({ open, needs, note, onChange, onClose }: { open: boolean; needs: Needs; note?: ReactNode; onChange: (needs: Needs) => void; onClose: () => void }) {
  const t = useT('rider');
  return (
    <Sheet open={open} onClose={onClose} title={t('price.needs')} closeLabel={t('price.done')} footer={note}>
      <Text>{t('price.needsBody')}</Text>
      <List>
        {NEEDS.map((need) => (
          <ToggleRow key={need} icon={ICON[need]} label={t(`need.${need}`)} detail={t(`need.${need}Detail`)} value={needs[need]} onChange={(on) => onChange({ ...needs, [need]: on })} />
        ))}
      </List>
    </Sheet>
  );
}
