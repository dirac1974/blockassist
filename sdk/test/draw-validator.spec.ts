// The draw, from the beacon to the verdict, on a real validator. The program accepts one beacon only,
// 25 hours after the dispute, so this test starts a validator of its own whose clock runs at the time
// of a recorded beacon (core/rules/draw-vectors.json), and puts rides in the states it needs into the
// genesis block. The programs, the beacon and its signature check are the real ones.
//
// Skipped unless BLOCKASSIST_PROGRAMS names the folder with the built programs. Needs
// solana-test-validator and faketime, and the ports 8899 and 8900:
//   BLOCKASSIST_PROGRAMS=../contracts/target/deploy npx vitest run test/draw-validator.spec.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BN } from '@coral-xyz/anchor';
import { Keypair, PublicKey } from '@solana/web3.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';

const PROGRAMS = process.env.BLOCKASSIST_PROGRAMS;
const RPC = 'http://127.0.0.1:8899';
const T = 120_000;
const HOUR = 3_600n;
const DAY = 24n * HOUR;

const recorded = JSON.parse(readFileSync(join(__dirname, '..', '..', 'core', 'rules', 'draw-vectors.json'), 'utf8')).panel;
const DISPUTED_AT = BigInt(recorded.disputedAt);
const BEACON = { number: BigInt(recorded.first.round), signature: Buffer.from(recorded.first.signature, 'hex') };
// The validator's clock at its start.
const START = Number(recorded.first.time) + 60;

const sha256 = (bytes: Uint8Array): Uint8Array => createHash('sha256').update(bytes).digest();
const bn = (n: bigint) => new BN(n.toString());
const NOBODY = PublicKey.default;

describe.runIf(!!PROGRAMS)('a panel drawn on a validator', () => {
  const client = new sdk.BlockAssistClient(sdk.clusterConfig('localnet', { rpcUrl: RPC }));
  const { ids } = client;
  // The same keys in every run, so that a red run can be repeated. Anybody can work them out.
  const keypair = (name: string) => Keypair.fromSeed(sha256(Buffer.from(`blockassist:test:${name}`)));
  const [payer, rider, driver, operator] = ['payer', 'rider', 'driver', 'operator'].map(keypair);
  const byKey = (a: Keypair, b: Keypair) => Buffer.compare(a.publicKey.toBuffer(), b.publicKey.toBuffer());
  const people = (list: string, count: number) => Array.from({ length: count }, (_, i) => keypair(`${list} ${i}`)).sort(byKey);
  const [riders, drivers] = [people('riders', 24), people('drivers', 21)];
  const everybody = new Map([...riders, ...drivers].map((kp) => [kp.publicKey.toBase58(), kp]));
  const keys = (list: Keypair[]) => list.map((kp) => kp.publicKey);
  const lists = { riders: keys(riders), drivers: keys(drivers) };
  // Ten people of a panel that was drawn before the validator started.
  const earlier = [...riders.slice(0, 5), ...drivers.slice(0, 5)];

  const dispute = (id: number, disputedAt: bigint) => {
    const rideId = new Uint8Array(32).fill(id);
    return { rideId, ride: sdk.ridePda(ids, rider.publicKey, rideId), disputedAt };
  };
  const undrawn = dispute(1, DISPUTED_AT);
  // Its first panel can be seated now.
  const claimed = dispute(2, DISPUTED_AT - DAY);
  // Its first panel failed, and the redraw belongs to the recorded beacon.
  const failed = dispute(3, DISPUTED_AT - 3n * DAY);
  const ref = (d: { ride: PublicKey; disputedAt: bigint }, round = 0) => ({ ride: d.ride, disputedAt: d.disputedAt, round });

  let validator: ChildProcess | undefined;
  let output = '';

  // ---------------------------------------------------------------- the genesis block

  const files = mkdtempSync(join(tmpdir(), 'ba-draw-'));
  const flags: string[] = [];

  async function put(program: 'rides' | 'jury', address: PublicKey, name: string, fields: object, extra = Buffer.alloc(0)): Promise<void> {
    const data = Buffer.concat([await sdk.compiledIdl(program).coder.accounts.encode(name, fields), extra]);
    const account = { lamports: 1_000_000_000, data: [data.toString('base64'), 'base64'], owner: ids[program].toBase58(), executable: false, rentEpoch: 0 };
    const file = join(files, `${address.toBase58()}.json`);
    writeFileSync(file, JSON.stringify({ pubkey: address.toBase58(), account }));
    flags.push('--account', address.toBase58(), file);
  }

  const bump = (seeds: (string | Uint8Array)[], program: PublicKey) =>
    PublicKey.findProgramAddressSync(seeds.map((s) => Buffer.from(s as string)), program)[1];
  const u64 = (n: bigint) => bn(n).toArrayLike(Buffer, 'le', 8);

  const putRide = (d: ReturnType<typeof dispute>) =>
    put('rides', d.ride, 'ride', {
      version: 1,
      rider: rider.publicKey,
      driver: driver.publicKey,
      payer: payer.publicKey,
      rideId: [...d.rideId],
      termsHash: Array(32).fill(0),
      usdcMint: NOBODY,
      fare: bn(14_200_000n),
      state: { panel: {} },
      ...Object.fromEntries(['bookedAt', 'acceptedAt', 'arrivedAt', 'startedAt', 'endedAt'].map((name) => [name, bn(d.disputedAt - HOUR)])),
      endedByTimeout: false,
      disputedAt: bn(d.disputedAt),
      settledAt: new BN(0),
      riderOffer: null,
      driverOffer: null,
      highestDriverOffer: null,
      riderDue: new BN(0),
      driverDue: new BN(0),
      bump: bump(['ride', rider.publicKey.toBytes(), d.rideId], ids.rides),
      reserved: Array(64).fill(0),
    });

  const putPanel = (d: ReturnType<typeof dispute>, claims: number[], claimDeadline: bigint) =>
    put('jury', sdk.panelPda(ids, ref(d)), 'panel', {
      ride: d.ride,
      disputedAt: bn(d.disputedAt),
      round: 0,
      payer: payer.publicKey,
      pool: new BN(0),
      beacon: new BN(1),
      redrawBeacon: bn(BEACON.number),
      invited: keys(earlier),
      claimed: earlier.map((_, i) => claims.includes(i)),
      fifthIsRider: false,
      reviewers: Array(5).fill(NOBODY),
      commitments: Array(5).fill(Array(32).fill(0)),
      votes: Array(5).fill(255),
      claimDeadline: bn(claimDeadline),
      commitDeadline: bn(claimDeadline + 48n * HOUR),
      openingDeadline: bn(claimDeadline + 54n * HOUR),
      bump: bump(['panel', d.ride.toBytes(), u64(d.disputedAt), Uint8Array.of(0)], ids.jury),
    });

  const putClaims = (reviewer: PublicKey, panel: PublicKey, claimedAt: bigint) =>
    put('jury', sdk.claimsPda(ids, reviewer), 'claims', {
      reviewer,
      payer: payer.publicKey,
      latest: Array.from({ length: 12 }, (_, i) =>
        i === 0
          ? { panel, claimedAt: bn(claimedAt), busyUntil: bn(claimedAt + 66n * HOUR) }
          : { panel: NOBODY, claimedAt: new BN(0), busyUntil: new BN(0) },
      ),
      bump: bump(['claims', reviewer.toBytes()], ids.jury),
    });

  async function genesis(): Promise<void> {
    await put('jury', sdk.configPda(ids.jury), 'juryConfig', {
      admin: keypair('admin').publicKey,
      pendingAdmin: NOBODY,
      operator: operator.publicKey,
      pendingOperator: NOBODY,
      approver: keypair('approver').publicKey,
      pendingApprover: NOBODY,
      poolsPosted: new BN(1),
      oldestPool: new BN(0),
      bump: bump(['config'], ids.jury),
    });
    const header = {
      epoch: new BN(0),
      payer: payer.publicKey,
      riders: riders.length,
      drivers: drivers.length,
      keptRiders: 0,
      keptDrivers: 0,
      operator: operator.publicKey,
      eligibility: Array(32).fill(0),
      content: Array(32).fill(1),
      postedAt: bn(DISPUTED_AT - 30n * DAY),
      bump: bump(['pool', u64(0n)], ids.jury),
    };
    await put('jury', sdk.poolPda(ids, 0n), 'pool', header, Buffer.concat([...lists.riders, ...lists.drivers].map((key) => key.toBuffer())));
    for (const d of [undrawn, claimed, failed]) await putRide(d);
    await putPanel(claimed, [0, 1, 2, 5, 6, 7], BigInt(START) - 1n);
    // Its last deadline was an hour before the beacon.
    await putPanel(failed, [3], BigInt(recorded.first.time) - 55n * HOUR);
    await putClaims(earlier[3].publicKey, sdk.panelPda(ids, ref(failed)), BigInt(START) - 67n * HOUR);
    for (const { publicKey } of earlier.slice(0, 2)) await putClaims(publicKey, sdk.panelPda(ids, ref(claimed)), BigInt(START) - 13n * HOUR);
    await putClaims(earlier[9].publicKey, keypair('an old panel').publicKey, BigInt(START) - 31n * DAY);
  }

  beforeAll(async () => {
    await genesis();
    const programs = (['rides', 'jury'] as const).flatMap((p) => ['--bpf-program', ids[p].toBase58(), join(PROGRAMS!, `${p}.so`)]);
    const offset = START - Math.floor(Date.now() / 1_000);
    validator = spawn(
      'faketime',
      // `exec` form: the child is the validator itself, so that kill() reaches it.
      ['-m', '-f', `${offset < 0 ? '' : '+'}${offset}`, 'solana-test-validator', '--reset', '--ledger', join(files, 'ledger'), '--mint', payer.publicKey.toBase58(), ...programs, ...flags],
      { env: { ...process.env, FAKETIME_DONT_FAKE_MONOTONIC: '1' } },
    );
    for (const stream of [validator.stdout, validator.stderr]) stream?.on('data', (chunk) => (output = (output + chunk).slice(-4_000)));
    for (let i = 0; i < 90; i++) {
      if (validator.exitCode !== null) break;
      const slot = await client.connection.getSlot('confirmed').catch(() => 0);
      if (slot > 2) return;
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error(`the validator did not start: ${output}`);
  }, T);

  afterAll(() => {
    validator?.kill('SIGTERM');
  });

  // ---------------------------------------------------------------- the draw

  // The jury's events in a transaction, as [name, data].
  async function jury(sig: string): Promise<[string, unknown][]> {
    return (await client.getEvents(sig)).filter((e) => e.program === 'jury').map((e) => [e.name, e.data]);
  }

  // The keys as an event has them, where an empty place is the all-zero key.
  const inEvent = (list: (PublicKey | null)[]) => list.map((key) => key ?? NOBODY);

  async function draw(d: ReturnType<typeof dispute>, round: number, firstRound: PublicKey[] | null) {
    expect(await client.getDrawBeacon(d.ride)).toEqual({ round, beacon: BEACON.number });
    const { instructions, panel } = await client.drawPanel({ payer: payer.publicKey, ride: d.ride, round, signature: BEACON.signature });
    const sig = await client.send(instructions, [payer]);
    const drawn = (await client.getPanel(d.ride))!;
    const expected = sdk.repeatDraw(sha256, {
      ride: d.ride,
      parties: await client.getRide(d.ride),
      disputedAt: d.disputedAt,
      signature: BEACON.signature,
      pool: (await sdk.fetchPool(client.connection, ids, drawn.pool))!,
      firstRound,
    });
    expect({ invited: drawn.invited, fifthSeat: drawn.fifthSeat }).toEqual(expected);
    const { claimDeadline, commitDeadline, openingDeadline } = drawn;
    expect([commitDeadline - claimDeadline, openingDeadline - commitDeadline]).toEqual([48n * HOUR, 6n * HOUR]);
    expect(Math.abs(Number(claimDeadline - 12n * HOUR) - START)).toBeLessThan(600);
    const event = {
      ...ref(d, round),
      pool: 0n,
      beacon: BEACON.number,
      invited: inEvent(expected.invited),
      fifthIsRider: expected.fifthSeat === 'rider',
      claimDeadline,
      commitDeadline,
      openingDeadline,
    };
    expect(await jury(sig)).toEqual([['panelDrawn', event]]);
    return { panel, drawn };
  }

  it('the lists read back as they were written', async () => {
    const pool = await client.getPoolFor((await client.getRide(undrawn.ride)).bookedAt);
    expect(pool).toMatchObject({ epoch: 0n, ...lists });
    expect(await client.getPoolFor(pool!.postedAt! + sdk.PUBLIC_BEFORE_BOOKING_SECS - 1n)).toBeNull();
  }, T);

  it('anyone submits the beacon, and the SDK repeats the draw; an invited person claims a seat', async () => {
    const { panel, drawn } = await draw(undrawn, 0, null);
    // Somebody without a claim of their own in the genesis block.
    const invite = drawn.invited.findIndex((key) => key && !earlier.some((kp) => kp.publicKey.equals(key)));
    const first = everybody.get(drawn.invited[invite]!.toBase58())!;
    const claim = sdk.claimSeatIx(ids, { ...ref(undrawn), payer: payer.publicKey, reviewer: first.publicKey });
    const sig = await client.send([claim], [payer, first]);
    expect(await jury(sig)).toEqual([['seatClaimed', { ...ref(undrawn), invite }]]);
    const record = await sdk.fetchClaims(client.connection, ids, first.publicKey);
    expect(record).toMatchObject({ reviewer: first.publicKey, payer: payer.publicKey, latest: [{ panel, busyUntil: drawn.openingDeadline }] });
    expect((await client.getPanel(undrawn.ride))?.claimed).toEqual(Array.from({ length: 10 }, (_, i) => i === invite));
  }, T);

  it('five are seated, vote, and divide the fare', async () => {
    // The panel still needs this person, so the claim stays.
    const release = (who: Keypair) => client.releaseClaims({ signer: payer.publicKey, reviewer: who.publicKey, now: BigInt(START) });
    expect(await release(earlier[0])).toEqual([]);
    const seat = await client.send([sdk.seatPanelIx(ids, { ...ref(claimed), signer: payer.publicKey })], [payer]);
    const { claimed: claims, fifthSeat } = (await client.getPanel(claimed.ride))!;
    const five = sdk.seatOrder(claims, fifthSeat).map((place) => earlier[place]);
    expect(five).toEqual([0, 1, 5, 6, 7].map((place) => earlier[place]));
    const seen = await jury(seat);
    const expected: unknown[] = [['panelSeated', { ...ref(claimed), reviewers: keys(five) }]];

    const votes = [0, 3, 3, 4, sdk.VOTE_CANNOT_TELL];
    const salts = votes.map(() => sdk.randomBytes32());
    for (const [i, reviewer] of five.entries()) {
      const vote = { ...ref(claimed), reviewer: reviewer.publicKey };
      const commitment = sha256(sdk.voteCommitmentBytes(ids, { ...vote, vote: votes[i], salt: salts[i] }));
      seen.push(...(await jury(await client.send([sdk.commitVoteIx(ids, { ...vote, commitment })], [payer, reviewer]))));
      expected.push(['voteSealed', { ...ref(claimed), seat: i }]);
    }
    const open = votes.map((vote, i) => sdk.openVoteIx(ids, { ...ref(claimed), signer: payer.publicKey, seat: i, vote, salt: salts[i] }));
    seen.push(...(await jury(await client.send(open, [payer]))));
    expected.push(...votes.map((vote, i) => ['voteOpened', { ...ref(claimed), seat: i, vote }]));
    expect((await client.getPanel(claimed.ride))?.votes).toEqual(votes);

    const verdict = await client.send([sdk.finalizePanelIx(ids, { ...ref(claimed), signer: payer.publicKey })], [payer]);
    const all = await client.getEvents(verdict);
    expect(all.map((e) => `${e.program}.${e.name}`)).toEqual(['rides.rideMoved', 'rides.rideSettled', 'jury.panelDecided']);
    expect(all[1].data).toEqual({ ride: claimed.ride, by: sdk.RideSettledBy.Panel, riderAmount: 10_650_000n, driverAmount: 3_550_000n });
    seen.push(...(await jury(verdict)));
    expected.push(['panelDecided', { ...ref(claimed), votes: Uint8Array.from(votes), riderBps: 7_500 }]);

    // The dispute has ended: claims stop counting once somebody releases them, before or after the
    // panel's account is gone.
    const released = async (who: Keypair) => {
      for (const { instructions } of await release(who)) await client.send(instructions, [payer]);
      expect((await sdk.fetchClaims(client.connection, ids, who.publicKey))?.latest).toEqual([]);
      expect(await release(who)).toEqual([]);
    };
    await released(earlier[0]);

    seen.push(...(await jury(await client.send([sdk.closePanelIx(ids, { ...ref(claimed), signer: payer.publicKey, payer: payer.publicKey })], [payer]))));
    expected.push(['panelClosed', ref(claimed)]);
    expect(seen).toEqual(expected);
    expect(await client.getPanel(claimed.ride)).toBeNull();
    await released(earlier[1]);
  }, T);

  it('a panel that failed is drawn again from ten other people; claims that led nowhere are released', async () => {
    const { drawn } = await draw(failed, 1, keys(earlier));
    expect(drawn.redrawBeacon).toBeNull();
    const before = new Set(keys(earlier).map(String));
    expect(drawn.invited.filter((key) => before.has(String(key)))).toEqual([]);
    await expect(client.getDrawBeacon(failed.ride)).rejects.toThrow(/already drawn again/);

    const reviewer = earlier[3].publicKey;
    const [{ instructions }] = await client.releaseClaims({ signer: payer.publicKey, reviewer, now: BigInt(START) });
    await client.send(instructions, [payer]);
    expect((await sdk.fetchClaims(client.connection, ids, reviewer))?.latest).toEqual([]);
    const old = earlier[9].publicKey;
    await client.send([sdk.closeClaimsIx(ids, { signer: payer.publicKey, reviewer: old, payer: payer.publicKey })], [payer]);
    expect(await sdk.fetchClaims(client.connection, ids, old)).toBeNull();
  }, T);
});
