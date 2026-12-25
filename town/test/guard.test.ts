import { beforeAll, describe, expect, it } from 'vitest';
import { messageBytes, type Instruction } from '../../app/src/adapters/town/chain/message';
import { rideCall } from '../../app/src/adapters/town/chain/rides';
import { readSigned } from '../src/guard';
import { ids, Keypair, mintTo, PublicKey, sdk, SystemProgram, Transaction, type TransactionInstruction } from '../src/solana';
import { openPhone, type Phone } from './phone';

const [payer, me, other, ride, mint] = Array.from({ length: 5 }, () => Keypair.generate().publicKey) as [PublicKey, PublicKey, PublicKey, PublicKey, PublicKey];
const blockhash = Keypair.generate().publicKey.toBase58();
const read = (bytes: Uint8Array) => readSigned(Buffer.from(bytes), String(payer), String(me));
const app = (...instructions: Instruction[]) => read(messageBytes(String(payer), blockhash, instructions));
const solana = (...instructions: TransactionInstruction[]) => {
  const tx = new Transaction().add(...instructions);
  tx.feePayer = payer;
  tx.recentBlockhash = blockhash;
  return read(tx.serializeMessage());
};
const good = rideCall(String(me), String(ride), { call: 'confirm' });

describe('what the town pays for', () => {
  const by = { signer: me, ride };
  const of = { ride, disputedAt: 5n, round: 0 };
  it('the calls of a rider or a driver, also two for one ride, from either encoder', () => {
    expect(app(good)?.actions).toMatchObject([{ call: 'confirm', about: String(ride) }]);
    const two = app(rideCall(String(me), String(ride), { call: 'open_dispute', cents: 5 }), rideCall(String(me), String(ride), { call: 'ask_panel' }));
    expect(two?.actions.map((a) => a.call)).toEqual(['open_dispute', 'ask_panel']);
    const booking = sdk.bookRideIx(ids, { payer, rider: me, driver: other, usdcMint: mint, rideId: ride.toBytes(), fare: 7_000_000n, termsHash: other.toBytes() });
    expect(solana(booking)?.actions[0]?.call).toBe('book_ride');
  });

  it('the calls of a neighbor, each about one panel', () => {
    const panel = String(sdk.panelPda(ids, of));
    const calls = [
      sdk.claimSeatIx(ids, { ...of, payer, reviewer: me }), sdk.commitVoteIx(ids, { ...of, reviewer: me, commitment: ride.toBytes() }),
      sdk.openVoteIx(ids, { ...of, signer: me, seat: 1, vote: 2, salt: ride.toBytes() }),
    ];
    expect(calls.map((c) => solana(c)?.actions)).toMatchObject(['claim_seat', 'commit_vote', 'open_vote'].map((call) => [{ call, about: panel }]));
    expect(solana(calls[0]!, sdk.commitVoteIx(ids, { ...of, round: 1, reviewer: me, commitment: ride.toBytes() }))).toBeNull(); // two panels
    expect(solana(calls[0]!, sdk.confirmRideIx(ids, { signer: me, ride }))).toBeNull();
  });

  const refused: Record<string, () => unknown> = {
    "the payer's SOL sent to somebody": () => solana(SystemProgram.transfer({ fromPubkey: payer, toPubkey: me, lamports: 1 }), sdk.confirmRideIx(ids, by)),
    'test dollars made by the town': () => solana(...mintTo(payer, mint, me, me, 100)),
    'a money account paid for by the town': () => solana(sdk.createUsdcAtaIx(payer, me, mint), sdk.confirmRideIx(ids, by)),
    'a call in the name of the payer': () => solana(sdk.confirmRideIx(ids, { signer: payer, ride }), sdk.confirmRideIx(ids, by)),
    'a call for the clock': () => solana(sdk.expireRideIx(ids, by)),
    'a payout': () => solana(sdk.payOutRideIx(ids, { ...by, usdcMint: mint, to: sdk.RideParty.Rider, payee: me })),
    'closing a ride': () => solana(sdk.closeRideIx(ids, { ...by, usdcMint: mint, payer })),
    'the admin of the program': () => solana(sdk.setPausedIx('rides', ids, { admin: me, paused: true })),
    'a yes in the name of somebody else': () => solana(sdk.claimSeatIx(ids, { ...of, payer, reviewer: other })),
    'a yes in the name of the payer': () => solana(sdk.claimSeatIx(ids, { ...of, payer, reviewer: payer }), sdk.confirmRideIx(ids, by)),
    'a yes the person pays for': () => solana(sdk.claimSeatIx(ids, { ...of, payer: me, reviewer: me })),
    'a draw': () => solana(sdk.drawPanelIx(ids, { ...of, payer, signature: Buffer.alloc(64), pool: 0n, nextPool: null }), sdk.confirmRideIx(ids, by)),
    'giving out the seats, or the decision': () => solana(sdk.seatPanelIx(ids, { ...of, signer: me })) ?? solana(sdk.finalizePanelIx(ids, { ...of, signer: me })),
    'the lists of the jury program': () => solana(sdk.startPoolIx(ids, { payer, operator: me, epoch: 1n })),
    'a third signature': () => solana(sdk.confirmRideIx(ids, by), sdk.markArrivedIx(ids, { signer: other, ride })),
    'somebody else in the place of the person': () => solana(sdk.confirmRideIx(ids, { signer: other, ride })),
    'the payer a second time under another number': () => {
      const bytes = Buffer.from(messageBytes(String(payer), blockhash, [rideCall(String(me), String(other), { call: 'confirm' })]));
      payer.toBuffer().copy(bytes, bytes.indexOf(other.toBuffer()));
      return read(bytes);
    },
    'two rides at once': () => app(good, rideCall(String(me), String(other), { call: 'confirm' })),
    'four calls': () => app(good, good, good, good),
    'nothing at all': () => app(),
    'the same call of another program': () => app({ ...good, program: String(other) }),
    'a message that somebody else pays for': () => read(messageBytes(String(other), blockhash, [good])),
    'a message with a third signer hidden in the call': () => app({ ...good, accounts: [...good.accounts, { address: String(other), signs: true, changes: false }] }),
    'a message the person did not sign': () => app({ ...good, accounts: good.accounts.map((a) => ({ ...a, signs: false, changes: a.signs })) }),
    'bytes left over': () => read(Buffer.concat([messageBytes(String(payer), blockhash, [good]), Buffer.of(0)])),
    'half a message': () => read(messageBytes(String(payer), blockhash, [good]).slice(0, 90)),
    'an unknown call': () => app({ ...good, data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) }),
    'a call too short for its name': () => app({ ...good, data: Uint8Array.of(1) }),
    'a call without accounts': () => app({ ...good, accounts: [] }, good),
  };
  for (const [what, attempt] of Object.entries(refused)) it(`not: ${what}`, () => expect(attempt()).toBeNull());

  it('is not fooled by any changed byte: read as the same calls for the same person, or not at all', () => {
    const bytes = messageBytes(String(payer), blockhash, [good]);
    for (let i = 0; i < bytes.length; i++) {
      for (const flip of [1, 0x80]) {
        const changed = Uint8Array.from(bytes);
        changed[i]! ^= flip;
        const result = read(changed);
        if (result) expect(result.actions.every((a) => a.call === 'confirm')).toBe(true);
      }
    }
  });
});

describe('what the phone sends', () => {
  let phone: Phone;
  beforeAll(async () => { phone = await openPhone(); return () => phone.close(); });

  it('a booking the driver was told something else about, or nothing', async () => {
    const { trip, booking } = await phone.prepare();
    await expect(phone.town.send(await phone.sign([booking]))).rejects.toThrow('not_now');
    const cheaper = { ...trip, terms: { ...trip.terms, fareCents: trip.terms.fareCents - 10 } };
    await expect(phone.tell(trip.ride, { what: 'trip', trip: cheaper })).rejects.toThrow('not_now');
    const elsewhere = { ...trip, terms: { ...trip.terms, dropoff: trip.terms.pickup } };
    await phone.tell(trip.ride, { what: 'trip', trip: elsewhere });
    await expect(phone.town.send(await phone.sign([booking]))).rejects.toThrow('not_now');
    for (const terms of [{ rider: trip.terms.driver }, { driver: phone.me }, { driver: Keypair.generate().publicKey.toBase58() }]) {
      await expect(phone.tell(trip.ride, { what: 'trip', trip: { ...trip, terms: { ...trip.terms, ...terms } } })).rejects.toThrow('not_now');
    }
    expect(await phone.cents(phone.me)).toBe(100_00);
    await phone.tell(trip.ride, { what: 'trip', trip });
    expect(await phone.town.send(await phone.sign([booking]))).toEqual({ sent: 'done' });
  });

  it('a signature of somebody else: the chain refuses it', async () => {
    const { trip, booking } = await phone.prepare();
    await phone.tell(trip.ride, { what: 'trip', trip });
    expect(await phone.town.send(await phone.sign([booking], Keypair.generate()))).toMatchObject({ sent: 'refused' });
  });

  it('the same bytes twice: done, once, also after the clock has moved', async () => {
    const { trip, booking } = await phone.prepare();
    await phone.tell(trip.ride, { what: 'trip', trip });
    const bytes = await phone.sign([booking]);
    const before = await phone.cents(phone.me);
    expect(await phone.town.send(bytes)).toEqual({ sent: 'done' });
    await phone.town.skip({ ride: trip.ride });
    await phone.pass(200);
    expect(await phone.town.send(bytes)).toEqual({ sent: 'done' });
    expect(await phone.cents(phone.me)).toBe(before - trip.terms.fareCents);
  });

  it('bytes signed long ago: to be signed again, and nothing has happened', async () => {
    const { trip, booking } = await phone.prepare();
    await phone.tell(trip.ride, { what: 'trip', trip });
    const bytes = await phone.sign([booking]);
    await phone.pass(100);
    expect(await phone.town.send(bytes)).toEqual({ sent: 'sign_again' });
    expect(await phone.town.send(await phone.sign([booking]))).toEqual({ sent: 'done' });
  });

  it('more than the person has: the token program says no', async () => {
    let answer = null;
    for (let i = 0; i < 12 && !answer; i++) {
      const { trip, booking } = await phone.prepare();
      await phone.tell(trip.ride, { what: 'trip', trip });
      const sent = await phone.town.send(await phone.sign([booking]));
      if (sent.sent === 'refused') answer = sent;
    }
    expect(answer).toEqual({ sent: 'refused', program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', error: 1 });
    const before = await phone.cents(phone.me);
    await phone.town.addDollars({ cents: 100_00 });
    expect(await phone.cents(phone.me)).toBe(before + 100_00);
  });
});
