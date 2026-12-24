// jury program: the lists that reviewers are drawn from. scripts/devnet/cluster-policy.ts looks for the
// name of the first suite.
//
// These tests show what two signatures and slow changes stop. They do not show that the people in a
// list are suitable: the program cannot check that.

import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { DAY } from './ride-bench';
import { BOOKED_AT, ELIGIBILITY, JuryBench, NO_KEY, PUBLIC, changed, keysOf, sorted, sortedPeople } from './jury-bench';

type Lists = [riders: PublicKey[], drivers: PublicKey[]];

describe('two signatures and slow changes for the lists of reviewers', () => {
  const b = new JuryBench();
  const { payer, attacker, operator, approver } = b;
  const refused = (call: Promise<unknown>, name: string) => b.refusedByJury(call, name);
  // Posted by the bench one second less than 72 hours before BOOKED_AT, as pool 1.
  const LATEST_AT = BOOKED_AT - PUBLIC + 1;
  // 24 riders and 20 drivers: two may join and two may leave each list.
  let riders: PublicKey[];
  let drivers: PublicKey[];
  const discard = (epoch: number) => b.closePool(epoch, null, operator);
  const read = async (epoch: number) => Buffer.from((await b.context.banksClient.getAccount(b.pool(epoch)))!.data);

  before(async () => {
    await b.start();
    const { riders: count } = await b.jury.account.pool.fetch(b.pool(1));
    const keys = (await read(1)).subarray(-32 * 44);
    const all = Array.from({ length: 44 }, (_, i) => new PublicKey(keys.subarray(32 * i, 32 * i + 32)));
    [riders, drivers] = [all.slice(0, count), all.slice(count)];
    expect([riders.length, drivers.length]).to.deep.equal([24, 20]);
  });

  describe('writing', () => {
    it('only the operator writes, sorted, each key once, at least 20 in each list', async () => {
      await refused(b.startPool(2, attacker), 'Unauthorized');
      await refused(b.startPool(2, approver), 'Unauthorized');
      await b.startPool(2);
      await refused(b.startPool(2), 'AlreadyInUse'); // one draft at a time
      await refused(b.startPool(3), 'ConstraintSeeds');
      await refused(b.addToPool(2, 'riders', riders.slice(0, 1), attacker), 'Unauthorized');

      await refused(b.addToPool(2, 'riders', [riders[1], riders[0]]), 'InvalidList');
      await refused(b.addToPool(2, 'riders', [riders[0], riders[0]]), 'InvalidList');
      await refused(b.addToPool(2, 'riders', [NO_KEY]), 'InvalidList');
      await b.addToPool(2, 'riders', riders.slice(0, 10));
      await refused(b.addToPool(2, 'riders', [riders[9]]), 'InvalidList'); // also across two calls
      await b.addToPool(2, 'riders', riders.slice(10, 23));
      // 19 drivers: one left, which is slow enough, but too few remain.
      await b.addToPool(2, 'drivers', drivers.slice(0, 19));
      await refused(b.addToPool(2, 'riders', riders.slice(23)), 'InvalidList');
      await refused(b.submitPool(2), 'PoolTooSmall');
      await b.addToPool(2, 'drivers', drivers.slice(19));
      await refused(b.submitPool(2, attacker), 'Unauthorized');
      await refused(b.submitPool(2, approver), 'Unauthorized');
      await b.submitPool(2);
    });

    it('only the operator throws a draft away, also a submitted one; its rent goes back to the payer', async () => {
      for (const other of [attacker, approver, b.admin]) await refused(b.closePool(2, null, other), 'Unauthorized');
      const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(b.pool(2))];
      await discard(2);
      expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);
    });
  });

  describe('slow changes', () => {
    async function submitted([newRiders, newDrivers]: Lists, error?: string): Promise<void> {
      await b.draft(2, newRiders, newDrivers);
      if (error) await refused(b.submitPool(2), error);
      else await b.submitPool(2);
      await discard(2);
    }

    it('a tenth of each list may join and a tenth leave, counted for each list alone', async () => {
      await submitted([riders, drivers]);
      await submitted([changed(riders, 2, 2), changed(drivers, 2, 2)]);
      await submitted([changed(riders, 0, 2), changed(drivers, 0, 2)]);
      const tooFast: Lists[] = [
        [changed(riders, 3, 0), drivers],
        [changed(riders, 0, 3), drivers],
        [riders, changed(drivers, 3, 3)],
        [riders, changed(drivers, 0, 3)],
        // Nobody joins one list for the other's share.
        [changed(riders, 0, 0), changed(drivers, 1, 3)],
      ];
      for (const lists of tooFast) await submitted(lists, 'TooManyChanges');
    });

    it('somebody who moves to the other list leaves one and joins the other', async () => {
      const move = (count: number): Lists => [
        sorted([...riders.slice(count), ...drivers.slice(0, count)]),
        sorted([...drivers.slice(count), ...riders.slice(0, count)]),
      ];
      await submitted(move(2));
      await submitted(move(3), 'TooManyChanges');
    });

    it('is measured against the latest posted lists, not against others the caller names', async () => {
      await b.startPool(2);
      const add = (previous: PublicKey | null) => b.addToPool(2, 'riders', riders.slice(0, 1), operator, previous);
      const wrong = [b.pool(0), null, b.pool(2)];
      for (const previous of wrong) await refused(add(previous), 'WrongPreviousPool');
      const copy = Keypair.generate().publicKey;
      b.context.setAccount(copy, { lamports: 1_000_000_000, data: await read(1), owner: SystemProgram.programId, executable: false });
      await refused(add(copy), 'AccountOwnedByWrongProgram');
      await b.addToPool(2, 'riders', riders);
      await b.addToPool(2, 'drivers', drivers);
      for (const previous of wrong) await refused(b.submitPool(2, operator, previous), 'WrongPreviousPool');
      await b.submitPool(2);
      const content = b.content(2, riders, drivers);
      await b.at(LATEST_AT + 7 * DAY - 1);
      for (const previous of wrong) await refused(b.approvePool(2, content, approver, previous), 'WrongPreviousPool');
      await discard(2);
    });
  });

  describe('the second signature', () => {
    let next: Lists;
    let content: Buffer;

    it('nobody but the approver can approve, and only what the operator has submitted', async () => {
      next = [changed(riders, 2, 2), changed(drivers, 1, 2)];
      content = b.content(2, ...next);
      await b.at(LATEST_AT + 7 * DAY - 1);
      await b.draft(2, ...next);
      for (const early of [content, Buffer.alloc(32)]) await refused(b.approvePool(2, early), 'WrongContent');
      await b.submitPool(2);
      const pool = await b.jury.account.pool.fetch(b.pool(2));
      expect(pool.postedAt.toNumber(), 'submitting posts nothing').to.equal(0);
      for (const other of [operator, b.admin, attacker]) await refused(b.approvePool(2, content, other), 'Unauthorized');
    });

    it('nothing changes between submitting and approving', async () => {
      const before = await read(2);
      await refused(b.addToPool(2, 'drivers', keysOf(sortedPeople(1))), 'PoolSubmitted');
      await refused(b.submitPool(2), 'PoolSubmitted');
      expect((await read(2)).equals(before)).to.equal(true);
    });

    it('an approval fits one content only: number, lists, their split and the eligibility statement', async () => {
      const [newRiders, newDrivers] = next;
      const others = [
        b.content(1, ...next),
        b.content(2, riders, drivers),
        b.content(2, newRiders.slice(0, -1), [newRiders[newRiders.length - 1], ...newDrivers]),
        b.content(2, newRiders, newDrivers, Buffer.alloc(32)),
        Buffer.alloc(32),
      ];
      for (const other of others) await refused(b.approvePool(2, other), 'WrongContent');
    });

    it('an approval signed for one draft is useless for the next one', async () => {
      await b.at(LATEST_AT + 7 * DAY);
      await discard(2);
      const other: Lists = [next[0], changed(drivers, 1, 2)];
      await b.draft(2, ...other);
      await b.submitPool(2);
      await refused(b.approvePool(2, content), 'WrongContent');
      await discard(2);
      await b.draft(2, ...next);
      await b.submitPool(2);
    });

    it('an operator who was replaced gets nothing through, even with the approver', async () => {
      const successor = Keypair.generate();
      try {
        b.writeJuryConfig(2, 0, { operator: successor.publicKey });
        await refused(b.approvePool(2, content), 'Unauthorized');
      } finally {
        b.writeJuryConfig();
      }
    });

    it('takes effect when the approver signs, a week after the last posting at the earliest', async () => {
      // Submitted before the week was over; that alone does not help.
      await b.at(LATEST_AT + 7 * DAY - 1);
      await refused(b.approvePool(2, content), 'TooEarly');
      await b.at(LATEST_AT + 7 * DAY + 5);
      await b.approvePool(2, content);
      const pool = await b.jury.account.pool.fetch(b.pool(2));
      expect([pool.epoch, pool.postedAt].map(Number)).to.deep.equal([2, LATEST_AT + 7 * DAY + 5]);
      expect([pool.riders, pool.drivers, pool.keptRiders, pool.keptDrivers]).to.deep.equal([24, 21, 22, 19]);
      expect(String(pool.operator)).to.equal(String(operator.publicKey));
      expect([pool.eligibility, pool.content].map((h: number[]) => Buffer.from(h).toString('hex'))).to.deep.equal(
        [ELIGIBILITY, content].map((h) => h.toString('hex')),
      );
      const stored = Buffer.concat([...next[0], ...next[1]].map((key) => key.toBuffer()));
      expect((await read(2)).subarray(-stored.length).equals(stored)).to.equal(true);
      const config = await b.jury.account.juryConfig.fetch(b.configAddress());
      expect(config.poolsPosted.toNumber()).to.equal(3);
    });

    it('nothing changes after posting, not even with both signatures', async () => {
      const before = await read(2);
      await refused(b.addToPool(2, 'drivers', keysOf(sortedPeople(1))), 'PoolSubmitted');
      await refused(b.submitPool(2), 'PoolSubmitted');
      await refused(b.approvePool(2, content), 'PoolPosted');
      await refused(discard(2), 'TooEarly');
      expect((await read(2)).equals(before)).to.equal(true);
    });

    it('several drafts do not add up: each is compared with the posted lists, and waits its own week', async () => {
      const [now] = next;
      const once = changed(now, 2, 2);
      await b.draft(3, once, next[1]);
      await b.submitPool(3);
      await refused(b.approvePool(3, b.content(3, once, next[1])), 'TooEarly');
      await discard(3);
      // Another tenth on top of the draft that was thrown away.
      await b.draft(3, changed(once, 2, 2), next[1]);
      await refused(b.submitPool(3), 'TooManyChanges');
      await discard(3);
    });
  });

  // In a suite of its own: mocha runs a suite's tests before the suites inside it.
  describe('closing', () => {
    it('old lists stay for 30 days after the next ones took over, then close in order, rent to the payer', async () => {
      const tookOver = LATEST_AT + PUBLIC;
      await b.at(tookOver + 30 * DAY - 1);
      await refused(b.closePool(0, 1), 'TooEarly');
      await b.wait(1);
      await refused(b.closePool(0, null), 'TooEarly');
      await refused(b.closePool(0, 2), 'TooEarly');
      await refused(b.closePool(1, 2), 'TooEarly'); // pool 0 is still there
      await refused(b.closePool(0, 1, attacker, attacker.publicKey), 'Unauthorized');
      const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(b.pool(0))];
      await b.closePool(0, 1);
      expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);
      expect(await b.exists(b.pool(0))).to.equal(false);
      await b.wait(8 * DAY);
      await b.closePool(1, 2);
      // The newest lists stay, however old they are: without them there would be no panel at all.
      await b.wait(400 * DAY);
      await refused(b.closePool(2, null), 'TooEarly');
    });
  });
});

describe('long lists of reviewers', () => {
  const COUNT = 1_000;
  const b = new JuryBench();
  const { operator } = b;

  it('1,000 riders and 1,000 drivers: 100 may change in each list, 101 may not', async () => {
    const lists = { riders: sortedPeople(COUNT), drivers: sortedPeople(COUNT) };
    await b.start(lists);
    const [riders, drivers] = [keysOf(b.riders), keysOf(b.drivers)];
    // The bench replaced two people in each list.
    const pool = await b.jury.account.pool.fetch(b.pool(1));
    expect([pool.keptRiders, pool.keptDrivers]).to.deep.equal([COUNT - 2, COUNT - 2]);

    // Compared with pool 1, whose first two people of pool 0 have left already.
    const posted = await b.context.banksClient.getAccount(b.pool(1));
    const keys = Buffer.from(posted!.data).subarray(-64 * COUNT);
    const at = (from: number) => Array.from({ length: COUNT }, (_, i) => new PublicKey(keys.subarray(32 * (from + i), 32 * (from + i) + 32)));
    const [now, then] = [at(0), at(COUNT)];
    expect(now.filter((key) => riders.some((k) => k.equals(key))).length).to.equal(COUNT - 2);
    expect(then.filter((key) => drivers.some((k) => k.equals(key))).length).to.equal(COUNT - 2);

    await b.draft(2, changed(now, 100, 100), changed(then, 100, 100));
    const { units } = await b.submitPool(2);
    console.log(`      submitting 1,000 + 1,000 people takes ${units} compute units`);
    expect(units).to.be.lessThan(100_000);
    await b.closePool(2, null, operator);
    await b.draft(2, now, changed(then, 101, 101));
    await b.refusedByJury(b.submitPool(2), 'TooManyChanges');
  });
});
