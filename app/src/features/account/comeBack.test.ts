import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const tab = new Map<string, string>();
beforeEach(() => {
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => tab.set(k, v), removeItem: (k: string) => tab.delete(k) });
});
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); tab.clear(); });

const [ME, SOMEBODY] = [{ samePerson: true }, { samePerson: false }];

it('leads back only the person who was here last', async () => {
  const { keepPage, keptPage } = await import('./comeBack');
  keepPage('/receipt/ride-12');
  expect(keptPage(SOMEBODY)).toBeNull();
  expect(keptPage(null)).toBeNull();
  expect(keptPage(ME)).toBe('/receipt/ride-12');
});

it('survives a reload while the code is being looked for, and is forgotten once used', async () => {
  (await import('./comeBack')).keepPage('/receipt/ride-12');
  vi.resetModules();
  const { forgetPage, keptPage } = await import('./comeBack');
  expect(keptPage(ME)).toBe('/receipt/ride-12');
  forgetPage();
  expect([keptPage(ME), tab.size]).toEqual([null, 0]);
  tab.set('blockassist.page', '//example.com');
  expect(keptPage(ME)).toBeNull();
});
