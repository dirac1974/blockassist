import { useT } from '@/i18n';
import { useNeighborsCanDecide } from '@/state';

/** What follows if two people do not agree, for the end of a sentence. */
export function useThen(): string {
  const t = useT('problem');
  return useNeighborsCanDecide() ? t('then.neighbors') : t('then.rule');
}
