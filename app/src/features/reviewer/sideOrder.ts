import type { Role } from '@blockassist/core';

/** The same case always shows the same order, and over many cases each side comes first about as often. */
export function sideOrder(caseId: string): [Role, Role] {
  let sum = 0;
  for (const letter of caseId) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
  return (sum >>> 4) % 2 === 0 ? ['rider', 'driver'] : ['driver', 'rider'];
}
