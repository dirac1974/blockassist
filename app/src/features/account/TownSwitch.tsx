import { useEffect, useState } from 'react';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { switchTo, townAnswers } from '@/state/mode';
import { townOf } from '@/state/town';
import { ConfirmDialog, ListRow } from '@/ui';

/** Which way this row would switch. Null without a test program on this computer: then there is nothing to choose. */
export function useTownSwitch(): 'on' | 'off' | null {
  const connected = townOf(useServices()) !== null;
  const [there, setThere] = useState(false);
  useEffect(() => {
    let current = true;
    if (!connected) void townAnswers().then((answers) => { if (current) setThere(answers); });
    return () => { current = false; };
  }, [connected]);
  return connected ? 'off' : there ? 'on' : null;
}

export function TownRow({ way, onPress }: { way: 'on' | 'off'; onPress: () => void }) {
  const t = useT('town');
  return <ListRow icon="flag" title={t(`switch.${way}`)} detail={t(`switch.${way}Detail`)} onPress={onPress} />;
}

export function TownQuestion({ way, open, onClose }: { way: 'on' | 'off'; open: boolean; onClose: () => void }) {
  const t = useT('town');
  const [going, setGoing] = useState(false);
  const go = () => {
    setGoing(true);
    switchTo(way === 'on' ? 'town' : 'practice').catch(() => setGoing(false));
  };
  return (
    <ConfirmDialog
      open={open} loading={going} title={t(`switch.${way}Title`)} body={t(`switch.${way}Body`)}
      confirmLabel={t(`switch.${way}Yes`)} cancelLabel={t('switch.stay')} onConfirm={go} onClose={onClose}
    />
  );
}
