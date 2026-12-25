import { describe, expect, it } from 'vitest';
import { pageSubject, pageTitleKey } from './pageTitles';

it('names pages by route, whatever the group or id', () => {
  expect(pageTitleKey(['(tabs)', 'ride'])).toBe('page.ride');
  expect(pageTitleKey(['ride', 'live', '[id]'])).toBe('page.live');
  expect(pageTitleKey(['review'])).toBe('page.review');
  expect(pageTitleKey(['review', '[id]'])).toBe('page.case');
  expect(pageTitleKey(['(tabs)', 'drive', 'earnings'])).toBe('page.earnings');
  expect(pageTitleKey(['safety', '[id]'])).toBe('page.help'); // it stays in the browser's history
  expect(pageTitleKey(['safety', 'notes'])).toBe('page.notes');
  expect(pageTitleKey([])).toBe('page.home');
});

describe('pageSubject', () => {
  it('is the same while only the minutes tick, in both languages', () => {
    expect(pageSubject('Denise is 6 minutes away')).toBe(pageSubject('Denise is 1 minute away'));
    expect(pageSubject('Denise llega en 6 minutos')).toBe(pageSubject('Denise llega en 1 minuto'));
  });
  it('changes when the page is about something new', () => {
    expect(pageSubject('Denise is 1 minute away')).not.toBe(pageSubject('Denise is here'));
  });
});
