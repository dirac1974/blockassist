import { useEffect, useState } from 'react';
import type { Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { announce, Button, ConfirmDialog } from '@/ui';

export function CancelRide({ ride, kind = 'secondary' }: { ride: Ride; kind?: 'primary' | 'secondary' }) {
  const t = useT('rider');
  const { network } = useServices();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // The question is about the ride as it was. When that changes, it is no longer the right question.
  useEffect(() => setOpen(false), [ride.state]);

  const cancel = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await network.act(ride.id, { type: 'cancel', by: 'rider' });
    } catch {
      setFailed(true);
      announce(`${t('cancel.failed')}. ${t('cancel.failedHelp')}`, { urgent: true });
    }
    setBusy(false);
  };

  const name = ride.driver?.firstName ?? '';
  const free = ride.state === 'on_the_way' ? t('cancel.coming', { name }) : ride.state === 'arrived' ? t('cancel.here', { name }) : t('cancel.searching');
  return (
    <>
      <Button kind={kind} label={t('cancel.button')} onPress={() => { setFailed(false); setOpen(true); }} />
      <ConfirmDialog
        open={open} danger loading={busy} title={t('cancel.title')} body={failed ? `${t('cancel.failed')}. ${t('cancel.failedHelp')}` : free}
        confirmLabel={t('cancel.yes')} cancelLabel={t('cancel.no')} onConfirm={() => void cancel()} onClose={() => setOpen(false)}
      />
    </>
  );
}
