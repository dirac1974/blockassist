import type { LngLat, Place } from '@blockassist/core';

const DOOR = 60; // meters: closer than this is the same place

const M_PER_DEGREE = 111_320;
/** Flat-earth distance: exact enough inside one city. */
export function metersBetween(a: LngLat, b: LngLat): number {
  const x = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(x, b[1] - a[1]) * M_PER_DEGREE;
}
export const samePlace = (a: Pick<Place, 'at'>, b: Pick<Place, 'at'>): boolean => metersBetween(a.at, b.at) < DOOR;

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const bare = (typed: string) => plain(typed).replace(/^(my|mi) /, '');
/** Whether somebody types the word for home, saved or not. */
export const namesHome = (typed: string, home: string): boolean => bare(typed).length >= 3 && plain(home).startsWith(bare(typed));

/**
 * Puts the person's own places first when their name is what was typed. The city list forgives typing mistakes, and
 * without this "home" also finds a hotel: once a name fits, only places that really contain the words stay.
 */
export function ownFirst(typed: string, own: readonly Place[], found: readonly Place[], home: string): Place[] {
  const text = bare(typed);
  if (text.length < 3) return [...found];
  const mine = own.filter((p) => plain(p.name).startsWith(text));
  if (mine.length === 0 && !namesHome(typed, home)) return [...found];
  return [...mine, ...found.filter((p) => plain(`${p.name} ${p.detail}`).includes(text) && !mine.some((m) => samePlace(m, p)))];
}
