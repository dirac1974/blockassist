import { expect, it } from 'vitest';
import { fitSign, wordWidth } from './signFit';

it('fits every word inside the plate', () => {
  for (const word of ['OWL', 'HERON', 'SANDSTONE', 'HUMMINGBIRD', 'ROADRUNNER']) {
    for (const width of [150, 288, 380]) {
      const size = fitSign(word, { width, height: 60 });
      expect(wordWidth(word) * size).toBeLessThanOrEqual(width);
      expect(size * 0.703).toBeLessThanOrEqual(60);
    }
  }
});
it('measures accents as their letters', () => expect(wordWidth('águila')).toBe(wordWidth('AGUILA')));
