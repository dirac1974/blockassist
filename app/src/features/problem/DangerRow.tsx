import { useRouter } from 'expo-router';
import { useT } from '@/i18n';
import { ListRow } from '@/ui';

/** Always reachable while a problem is open: something can also happen after the ride. */
export function DangerRow({ rideId }: { rideId: string }) {
  const router = useRouter();
  const t = useT('problem');
  return <ListRow role="button" icon="help" title={t('flow.danger.title')} onPress={() => router.push({ pathname: '/safety/[id]', params: { id: rideId } })} />;
}
