import { useT } from '@/i18n';
import { ListRow } from '@/ui';

/** On every page about a ride's problem, also when it is closed: something can also happen after the ride. */
export function DangerRow({ rideId }: { rideId: string }) {
  const t = useT('problem');
  return <ListRow icon="help" title={t('flow.danger.title')} to={{ pathname: '/safety/[id]', params: { id: rideId } }} />;
}
