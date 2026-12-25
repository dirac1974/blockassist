import { Notice, Sheet, Text, useTheme } from '@/ui';

/**
 * Says next to the button that a tap did not work. With very large text the notice would push the button and itself
 * off the page, so there it opens over the page.
 */
export function Failure({ title, help, onClose }: { title: string; help: string; onClose: () => void }) {
  const { textScale } = useTheme();
  if (textScale < 1.5) return <Notice live kind="warn" title={title}>{help}</Notice>;
  return <Sheet open title={title} onClose={onClose}><Text>{help}</Text></Sheet>;
}
