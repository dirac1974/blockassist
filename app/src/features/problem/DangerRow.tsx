import { useT } from '@/i18n';
import { ListRow } from '@/ui';

/** Always reachable while a problem is open: something can also happen after the ride. */
export function DangerRow({ rideId }: { rideId: string }) {
  const t = useT('problem');
  return <ListRow icon="help" title={t('flow.danger.title')} to={{ pathname: '/safety/[id]', params: { id: rideId } }} />;
}
