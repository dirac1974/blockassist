import { describe, expect, it } from 'vitest';
import { linesFor } from './linesFor';

describe('linesFor', () => {
  it('counts one line for short or empty text', () => {
    expect(linesFor('', 10)).toBe(1);
    expect(linesFor('hello you', 10)).toBe(1);
  });
  it('moves whole words, so it needs more lines than letters divided by width', () => {
    expect(linesFor('seven77 seven77 seven77', 10)).toBe(3); // 23 letters, 10 a line
  });
  it('breaks a word that is longer than a line', () => {
    expect(linesFor('abcdefghijkl', 5)).toBe(3);
    expect(linesFor('hi abcdefghijkl yo', 5)).toBe(4);
  });
  it('counts line breaks', () => expect(linesFor('a\nb\n\nc', 10)).toBe(4));
  it('survives no room at all', () => expect(linesFor('abc', 0)).toBe(3));
});
