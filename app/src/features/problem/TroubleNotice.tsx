import { useT } from '@/i18n';
import { Notice } from '@/ui';
import type { Trouble } from './useAct';

export function TroubleNotice({ trouble, name }: { trouble: Trouble | null; name: string }) {
  const t = useT('problem');
  if (trouble === 'changed') return <Notice live kind="warn" title={t('act.changed', { name })}>{t('act.changedBody')}</Notice>;
  if (trouble === 'moved') return <Notice live kind="warn" title={t('act.moved')}>{t('act.movedBody')}</Notice>;
  if (trouble === 'error') return <Notice live kind="warn" title={t('act.error')}>{t('act.errorBody')}</Notice>;
  return null;
}
