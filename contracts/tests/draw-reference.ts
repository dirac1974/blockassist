// The draw written a second time, from the decision log and not from the program (not a spec file).

import { PublicKey } from '@solana/web3.js';
import { createHash } from 'crypto';

const TWO_64 = 1n << 64n;
const sha256 = (...parts: Buffer[]) => createHash('sha256').update(Buffer.concat(parts)).digest();
const text = (s: string) => Buffer.from(s, 'ascii');

export interface DrawInput {
  signature: Buffer;
  ride: PublicKey;
  disputedAt: number;
  round: number;
  riders: PublicKey[];
  drivers: PublicKey[];
  barred: PublicKey[];
}

export interface Reference {
  // Five riders, then five drivers.
  invited: PublicKey[];
  fifthIsRider: boolean;
  // Keys the draw hit and had to pass over, because they are barred or drawn from the other list.
  passedOver: Set<string>;
}

export function referenceDraw(input: DrawInput): Reference {
  const at = Buffer.alloc(8);
  at.writeBigInt64LE(BigInt(input.disputedAt));
  const seed = sha256(text('blockassist:draw:1'), sha256(input.signature), input.ride.toBuffer(), at, Buffer.from([input.round]));

  const passedOver = new Set<string>();
  const taken = new Set(input.barred.map(String));
  function pick(stream: number, count: number, want: number, keys?: PublicKey[]): number[] {
    const picked: number[] = [];
    for (let k = 0; k < 256 && picked.length < want; k++) {
      const counter = Buffer.alloc(4);
      counter.writeUInt32LE(k);
      const x = sha256(text('blockassist:pick:1'), seed, Buffer.from([stream]), counter).readBigUInt64LE();
      if (x >= TWO_64 - (TWO_64 % BigInt(count))) continue;
      const index = Number(x % BigInt(count));
      if (picked.includes(index)) continue;
      const key = keys?.[index].toBase58();
      if (key && taken.has(key)) passedOver.add(key);
      else picked.push(index);
    }
    return picked;
  }

  const riders = pick(0, input.riders.length, 5, input.riders).map((i) => input.riders[i]);
  riders.forEach((key) => taken.add(key.toBase58()));
  const drivers = pick(1, input.drivers.length, 5, input.drivers).map((i) => input.drivers[i]);
  const [fifth] = pick(2, input.riders.length + input.drivers.length, 1);
  return { invited: [...riders, ...drivers], fifthIsRider: fifth < input.riders.length, passedOver };
}
