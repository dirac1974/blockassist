import type { LngLat, Place } from '@blockassist/core';
import { distanceMeters } from './geometry';
import { FAMILIAR_PLACES, OTHER_NAMES } from './places.data';

const SAME: Record<string, string> = {
  saint: 'st', street: 'st', avenue: 'ave', boulevard: 'blvd', road: 'rd', drive: 'dr', lane: 'ln', parkway: 'pkwy', highway: 'hwy',
  west: 'w', east: 'e', north: 'n', south: 's', centre: 'center', theatre: 'theater',
  // Spanish words people type for places that have English names.
  aeropuerto: 'airport', iglesia: 'church', catedral: 'cathedral', biblioteca: 'library', parque: 'park', supermercado: 'grocery', mercado: 'grocery',
  medico: 'doctor', veteranos: 'veterans', universidad: 'university', estadio: 'stadium', museo: 'museum', restaurante: 'restaurant', autobus: 'bus',
  desayuno: 'breakfast', sinagoga: 'synagogue', mezquita: 'mosque', templo: 'temple', catolica: 'catholic', tiendas: 'shopping', centro: 'center',
};
/** Somebody looking for their home has not misspelled "hotel". */
const OWN_HOME = new Set(['home', 'house', 'casa', 'hogar']);
const SKIP = new Set(['the', 'to', 'at', 'of', 'in', 'and', 'el', 'la', 'los', 'las', 'de', 'del', 'al']);

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’.]/g, '');

export function words(text: string): string[] {
  return plain(text).split(/[^a-z0-9]+/).filter(Boolean).map((w) => SAME[w] ?? w);
}

// Edits (insert, delete, replace, swap neighbors) between two words, giving up above the limit.
export function edits(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + change);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, before[j - 2]! + 1);
      row.push(best);
    }
    before = last;
    last = row;
  }
  return last[b.length]!;
}

// 3 the same, 2 the start of the word, 1 a small typing mistake, 0 no match.
function fit(typed: string, word: string): number {
  if (typed === word) return 3;
  if (word.startsWith(typed)) return 2;
  const limit = typed.length >= 7 ? 2 : typed.length >= 4 ? 1 : 0;
  if (!limit || /\d/.test(typed) || OWN_HOME.has(typed)) return 0;
  if (edits(typed, word, limit) <= limit) return 1;
  return word.length > typed.length && edits(typed, word.slice(0, typed.length), limit) <= limit ? 1 : 0;
}

interface Entry { place: Place; name: string[]; joined: string; other: string[]; detail: string[] }
const toEntry = (place: Place): Entry => ({
  place,
  name: words(place.name),
  joined: words(place.name).join(''),
  other: words(OTHER_NAMES.get(place.id) ?? ''),
  detail: words(place.detail),
});
const ENTRIES = FAMILIAR_PLACES.map(toEntry);

export interface Match { place: Place; score: number; byName: boolean }

// Every typed word must fit somewhere, so "Costco Henderson" does not bring up every Costco.
export function matchPlaces(text: string, near: LngLat): Match[] {
  const all = words(text);
  const typed = all.some((w) => !SKIP.has(w)) ? all.filter((w) => !SKIP.has(w)) : all;
  if (!typed.length) return [];
  const joined = typed.join('');
  const found: Match[] = [];
  for (const entry of ENTRIES) {
    let score = 0;
    let byName = true;
    for (const w of typed) {
      const best = (list: string[]) => list.reduce((top, word) => Math.max(top, fit(w, word)), 0);
      const name = best(entry.name);
      const other = best(entry.other);
      const detail = best(entry.detail);
      const value = Math.max(name * 4, other * 3, detail * 2);
      if (name < 2) byName = false;
      if (!value) {
        score = 0;
        break;
      }
      score += value;
    }
    if (joined.length >= 4 && entry.joined.startsWith(joined)) {
      score = Math.max(score, typed.length * 12);
      byName = true;
    }
    if (score) found.push({ place: entry.place, score: score / typed.length, byName });
  }
  return found.sort((a, b) => b.score - a.score || distanceMeters(near, a.place.at) - distanceMeters(near, b.place.at));
}
