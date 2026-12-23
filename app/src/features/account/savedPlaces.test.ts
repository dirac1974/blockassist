import { describe, expect, it } from 'vitest';
import type { Place } from '@blockassist/core';
import { translator } from '../../i18n/dictionary';
import { account } from '../../i18n/account';
import { rider } from '../../i18n/rider';
import { asHome, asSaved, inWords, newId } from './savedPlaces';

const found: Place = { id: 'osm-W123456', kind: 'address', name: '12 Elm St', detail: 'Las Vegas', at: [-115.21, 36.2] };
const pinned: Place = { id: 'pin--115.21,36.2', kind: 'pin', name: 'Spot on the map', detail: 'No address found here', at: [-115.21, 36.2] };

describe('saved places', () => {
  it('get an id that does not say where they are', () => {
    const t = translator(account, 'en');
    for (const place of [found, pinned]) {
      for (const saved of [asSaved(place, 'Ana', newId()), asHome(place, t)]) expect(saved.id).toMatch(/^(saved-[a-z0-9]+|home|home-pin)$/);
    }
    expect(newId()).not.toBe(newId());
  });

  it('say the same about the practice home as the pages of a ride, also when saved with older words', () => {
    const old: Place = { id: 'practice-home', kind: 'home', name: 'Practice home', detail: 'made up', at: [-115.2, 36.15] };
    for (const lang of ['en', 'es'] as const) {
      const words = translator(rider, lang);
      expect(inWords(old, translator(account, lang))).toMatchObject({ name: words('place.home'), detail: words('place.practiceHome') });
    }
  });
});
