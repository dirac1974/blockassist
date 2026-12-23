import { expect, it } from 'vitest';
import { pageTitleKey } from './pageTitles';

it('names pages by route, whatever the group or id', () => {
  expect(pageTitleKey(['(tabs)', 'ride'])).toBe('page.ride');
  expect(pageTitleKey(['ride', 'live', '[id]'])).toBe('page.live');
  expect(pageTitleKey(['review'])).toBe('page.review');
  expect(pageTitleKey(['review', '[id]'])).toBe('page.case');
  expect(pageTitleKey(['(tabs)', 'drive', 'earnings'])).toBe('page.earnings');
  expect(pageTitleKey([])).toBe('page.home');
});
