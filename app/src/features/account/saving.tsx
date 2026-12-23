import { useRef, useState } from 'react';
import { useT } from '@/i18n';
import { Notice, Sheet, Text } from '@/ui';

/** Saves one change at a time and remembers when that did not work. A change that answers `false` was not made either. */
export function useSave(failedBefore = false) {
  const [failed, setFailed] = useState(failedBefore);
  const saving = useRef(false);
  return {
    failed,
    forget: () => setFailed(false),
    async save(change: () => Promise<boolean | void>): Promise<boolean> {
      if (saving.current) return false;
      saving.current = true;
      setFailed(false);
      const saved = await change().then((made) => made !== false, () => false);
      saving.current = false;
      setFailed(!saved);
      return saved;
    },
  };
}

/** Over the page, so that it cannot be missed below a long list or with very large text. */
export function SaveFailed({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT('account');
  return <Sheet open={open} onClose={onClose} title={t('save.failed')}><Text>{t('save.failedHelp')}</Text></Sheet>;
}

/** The same words for a page that is already a sheet. */
export function SaveFailedNotice() {
  const t = useT('account');
  return <Notice live kind="warn" title={t('save.failed')}>{t('save.failedHelp')}</Notice>;
}
