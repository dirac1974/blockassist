import { useRouter } from 'expo-router';
import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button } from '@/ui';

/** Only riders have a receipt, with both places on it. A driver has earnings. */
export function MoneyButton({ ride, role, kind }: { ride: Ride; role: Role; kind?: 'primary' | 'secondary' }) {
  const router = useRouter();
  const t = useT('problem');
  return role === 'driver'
    ? <Button kind={kind} label={t('result.earnings')} onPress={() => router.navigate('/drive/earnings')} />
    : <Button kind={kind} label={t('result.receipt')} onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: ride.id } })} />;
}
