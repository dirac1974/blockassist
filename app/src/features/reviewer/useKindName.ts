import type { ProblemKind } from '@blockassist/core';
import { useT } from '@/i18n';

/** Neutral words for what a case is about: they do not say who is right. */
export function useKindName(): (kind: string) => string {
  const t = useT('problem');
  return (kind) => t(`kind.${kind as ProblemKind}`);
}
