import type { ProblemKind } from '@blockassist/core';
import { useT } from '@/i18n';

/** What was reported, in full words. Pages call it "the complaint", because nobody has decided yet whether it is true. */
export function useKindName(): (kind: string) => string {
  const t = useT('reviewer');
  return (kind) => t(`kind.${kind as Exclude<ProblemKind, 'lost_item' | 'unsafe'>}`);
}
