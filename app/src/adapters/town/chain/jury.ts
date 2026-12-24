import { sha256 } from '@noble/hashes/sha2.js';
import type { Role, VoteChoice } from '@blockassist/core';
import { NotGenuine, type RawAccount } from './accounts';
import { programAddress } from './address';
import { Reader, addressBytes, addressOf, equalBytes, join, u64, utf8, type Address } from './bytes';
import type { AccountUse, Instruction } from './message';
import { JURY, SYSTEM } from './programs';

// The jury program: its accounts, and the three calls a neighbor signs. Checked against contracts/idl/jury.json, the
// recorded panels of the town and the programs' own vote vectors.

const PLACES = 10;
const SEATS = 5;
const NOT_OPENED = 255;
/** In the order of the program: 0 to 4 are shares of the fare, 5 is "I can't tell". */
export const VOTES: readonly VoteChoice[] = [0, 2500, 5000, 7500, 10_000, 'cannot_tell'];

export const JURY_CONFIG = programAddress(JURY, [utf8('config')]);
export const JURY_EVENTS = programAddress(JURY, [utf8('__event_authority')]);

export interface PanelRef { ride: Address; disputedAt: number; round: 0 | 1 } // seconds
export const panelAddress = ({ ride, disputedAt, round }: PanelRef): Address =>
  programAddress(JURY, [utf8('panel'), addressBytes(ride), u64(BigInt(disputedAt)), Uint8Array.of(round)]);
export const poolAddress = (epoch: number): Address => programAddress(JURY, [utf8('pool'), u64(BigInt(epoch))]);
const claimsAddress = (reviewer: Address): Address => programAddress(JURY, [utf8('claims'), addressBytes(reviewer)]);

/** Times in seconds of the chain's clock. */
export interface ChainPanel extends PanelRef {
  payer: Address;
  pool: number;
  beacon: number;
  redrawBeacon: number | null;
  invited: (Address | null)[]; // by place: riders 0 to 4, drivers 5 to 9
  claimed: boolean[];
  fifthSeat: Role;
  reviewers: (Address | null)[]; // by seat, all null until the seats are given out
  sealed: (Uint8Array | null)[];
  votes: (number | null)[]; // once they are opened
  claimBy: number;
  sealBy: number;
  openBy: number;
}

const markOf = (name: string): Uint8Array => sha256(utf8(`account:${name}`)).slice(0, 8);
const NOBODY = new Uint8Array(32);

function decode<T>(name: string, account: RawAccount, read: (r: Reader) => T): T {
  if (account.owner !== JURY) throw new NotGenuine(`${name}: not an account of the jury program`);
  try {
    const r = new Reader(account.data);
    if (!equalBytes(r.take(8), markOf(name))) throw new RangeError('Something else');
    return read(r);
  } catch (error) {
    throw new NotGenuine(`${name}: cannot be read`, { cause: error });
  }
}

const times = <T>(count: number, read: () => T): T[] => Array.from({ length: count }, read);
const number = (value: bigint): number => {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Not a number that can be right');
  return Number(value);
};
const someone = (r: Reader): Address | null => {
  const bytes = r.take(32);
  return equalBytes(bytes, NOBODY) ? null : addressOf(bytes);
};

export function decodePanel(account: RawAccount): ChainPanel {
  return decode('Panel', account, (r) => {
    const ride = r.address(), disputedAt = number(r.i64()), round = r.u8();
    if (round !== 0 && round !== 1) throw new RangeError('A round there is not');
    const panel: ChainPanel = {
      ride, disputedAt, round, payer: r.address(), pool: number(r.u64()), beacon: number(r.u64()), redrawBeacon: number(r.u64()) || null,
      invited: times(PLACES, () => someone(r)), claimed: times(PLACES, () => r.bool()), fifthSeat: r.bool() ? 'rider' : 'driver',
      reviewers: times(SEATS, () => someone(r)),
      sealed: times(SEATS, () => { const seal = r.take(32); return equalBytes(seal, NOBODY) ? null : seal; }),
      votes: times(SEATS, () => { const vote = r.u8(); return vote === NOT_OPENED ? null : vote; }),
      claimBy: number(r.i64()), sealBy: number(r.i64()), openBy: number(r.i64()),
    };
    if (panel.votes.some((v) => v !== null && !(v in VOTES))) throw new RangeError('A vote there is not');
    return panel;
  });
}

/** One posting of both lists, in the order the draw counts them. */
export interface ChainPool { epoch: number; riders: Address[]; drivers: Address[]; postedAt: number | null }

export function decodePool(account: RawAccount): ChainPool {
  return decode('Pool', account, (r) => {
    const epoch = number(r.u64());
    r.address(); // who paid for it
    const [riders, drivers] = [r.u32(), r.u32()];
    r.take(4 + 4 + 3 * 32);
    const postedAt = number(r.i64()) || null;
    r.u8();
    return { epoch, riders: times(riders, () => r.address()), drivers: times(drivers, () => r.address()), postedAt };
  });
}

/** How many times lists were posted. The next ones would have this number. */
export const decodePoolsPosted = (account: RawAccount): number =>
  decode('JuryConfig', account, (r) => {
    r.take(6 * 32);
    return number(r.u64());
  });

// --- A neighbor's three calls ---

/** What is on the chain until votes may be opened. Without the salt nobody can find the vote behind it. */
export function sealOf(panel: Address, round: number, reviewer: Address, vote: number, salt: Uint8Array): Uint8Array {
  if (salt.length !== 32 || !(vote in VOTES)) throw new RangeError('Not a vote that can be sealed');
  return sha256(join(utf8('blockassist:vote:1'), addressBytes(panel), Uint8Array.of(round), addressBytes(reviewer), Uint8Array.of(vote), salt));
}

const reads = (address: Address): AccountUse => ({ address, signs: false, changes: false });
const changes = (address: Address): AccountUse => ({ address, signs: false, changes: true });
const signs = (address: Address): AccountUse => ({ address, signs: true, changes: false });

const call = (name: string, accounts: AccountUse[], ...args: Uint8Array[]): Instruction => ({
  program: JURY,
  accounts: [...accounts, reads(JURY_EVENTS), reads(JURY)],
  data: join(sha256(utf8(`global:${name}`)).slice(0, 8), ...args),
});

/** "Yes, I will help." `payer` pays the rent. */
export const claimSeat = (payer: Address, reviewer: Address, panel: PanelRef): Instruction =>
  call('claim_seat', [{ address: payer, signs: true, changes: true }, signs(reviewer), reads(JURY_CONFIG), changes(panelAddress(panel)), changes(claimsAddress(reviewer)), reads(SYSTEM)]);

export const commitVote = (reviewer: Address, panel: PanelRef, seal: Uint8Array): Instruction =>
  call('commit_vote', [signs(reviewer), reads(JURY_CONFIG), changes(panelAddress(panel))], seal);

/** Shows the vote to everybody. Only for when the program lets votes be opened. */
export const openVote = (signer: Address, panel: PanelRef, seat: number, vote: number, salt: Uint8Array): Instruction =>
  call('open_vote', [signs(signer), changes(panelAddress(panel))], Uint8Array.of(seat, vote), salt);
