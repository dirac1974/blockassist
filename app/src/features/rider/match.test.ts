import type { Place } from '@blockassist/core';
import { expect, it } from 'vitest';
import { ownFirst } from './match';

const place = (id: string, name: string, detail: string, lng: number): Place => ({ id, kind: id === 'home' ? 'home' : 'fun', name, detail, at: [lng, 36.1] });
const home = place('home', 'Home', '1200 Oakey Blvd', -115.2);
const bellagio = place('bellagio', 'Bellagio', '3600 Las Vegas Blvd S', -115.17);
const depot = place('depot', 'Home Depot', '1 Main St', -115.1);

it('offers the saved home, and no hotel, for the word home', () => {
  expect(ownFirst('home', [home], [bellagio, depot], 'Home')).toEqual([home, depot]);
  expect(ownFirst('My home', [home], [bellagio], 'Home')).toEqual([home]);
  expect(ownFirst('home', [], [bellagio], 'Home')).toEqual([]);
  expect(ownFirst('casa', [{ ...home, name: 'Casa' }], [bellagio], 'Casa')).toHaveLength(1);
});
it('leaves every other search as it was found', () => {
  expect(ownFirst('belagio', [home], [bellagio], 'Home')).toEqual([bellagio]);
  expect(ownFirst('ho', [home], [bellagio], 'Home')).toEqual([bellagio]);
});
