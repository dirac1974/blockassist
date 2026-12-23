import { useMemo } from 'react';
import { useT } from '@/i18n';
import type { MapWords, Padding } from '@/map/types';
import { radius, size, space, useTheme } from '@/ui';

/** What every map on these pages shares: words in the reader's language, and room for the buttons and the panel over it. */
export function useMapProps(): { words: MapWords; padding: Partial<Padding> } {
  const t = useT('rider');
  const { wide } = useTheme();
  return useMemo(() => ({
    words: {
      you: t('map.you'), pickHere: t('map.pickHere'), zoomIn: t('map.zoomIn'), zoomOut: t('map.zoomOut'),
      wholeRide: t('map.wholeRide'), moveHint: t('map.moveHint'),
    },
    padding: wide ? {} : { top: size.target + space.md + space.sm, bottom: radius.panel },
  }), [t, wide]);
}
