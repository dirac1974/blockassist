import { useT } from '@/i18n';
import { ListRow } from '@/ui';

/** Always there and always the same, so it does not tell whoever looks over a shoulder that there is a note. */
export function NotesRow() {
  const t = useT('problem');
  return <ListRow icon="list" title={t('notes.title')} to="/safety/notes" />;
}
