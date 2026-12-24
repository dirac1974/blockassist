/** Everything random goes through here, so a seeded source makes a whole practice run repeatable. */
export interface Chance {
  between(low: number, high: number): number; // whole number, both ends included
  happens(share: number): boolean;
  pick<T>(list: readonly T[]): T;
  bytes(): Uint8Array; // 32 of them, for numbers and draws. In practice they protect nothing, so this source need not be secret.
  code(): string;
}

export function createChance(random: () => number): Chance {
  const between = (low: number, high: number) => low + Math.min(high - low, Math.floor(random() * (high - low + 1)));
  return {
    between,
    happens: (share) => random() < share,
    pick: (list) => {
      if (list.length === 0) throw new RangeError('Nothing to pick from');
      return list[between(0, list.length - 1)]!;
    },
    bytes: () => Uint8Array.from({ length: 32 }, () => between(0, 255)),
    code: () => between(0, 36 ** 6 - 1).toString(36).padStart(6, '0'),
  };
}
