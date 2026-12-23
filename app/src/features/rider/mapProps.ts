import { useMemo } from 'react';
import type { Padding } from '@/map/types';
import { radius, size, space, useTheme } from '@/ui';

/**
 * Very large text leaves a strip of map that the Back and Help buttons cover. Pages that also say everything in words
 * go without it.
 */
export function useMapRoom(): boolean {
  const { wide, textScale } = useTheme();
  return wide || textScale < 1.5;
}

/** What every map on these pages shares: room for the buttons and the panel over it. */
export function useMapProps(): { padding: Partial<Padding> } {
  const { wide } = useTheme();
  return useMemo(() => ({
    padding: wide ? {} : { top: size.target + space.md + space.sm, bottom: radius.panel },
  }), [wide]);
}
