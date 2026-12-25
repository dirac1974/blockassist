import { expect, it } from 'vitest';
import { sideOrder } from './sideOrder';

it('puts each side first about as often, and never changes its mind about a case', () => {
  const ids = Array.from({ length: 2000 }, (_, i) => `ride-${i}-${(i * 7919).toString(36)}`);
  const riderFirst = ids.filter((id) => sideOrder(id)[0] === 'rider').length;
  expect(riderFirst).toBeGreaterThan(900);
  expect(riderFirst).toBeLessThan(1100);
  expect(sideOrder('ride-3-z8j46c')).toEqual(sideOrder('ride-3-z8j46c'));
});
