// jury program: the lists that reviewers are drawn from. scripts/devnet/cluster-policy.ts looks for the
// name of the first suite.
//
// These tests show what two signatures and slow changes stop. They do not show that the people in a
// list are suitable: the program cannot check that.

import { PublicKey, SystemProgram } from '@solana/web3.js';
import { expect } from 'chai';
import { DAY } from './ride-bench';
import { BOOKED_AT, ELIGIBILITY, JuryBench, NO_KEY, PLACES, PUBLIC, keysOf, sorted } from './jury-bench';

type Lists = [riders: PublicKey[], drivers: PublicKey[]];

describe('two signatures and slow changes for the lists of reviewers', () => {
  const b = new JuryBench();
  const { payer, attacker, operator, approver } = b;
  const refused = (call: Promise<unknown>, name: string) => b.refusedByJury(call, name);
  // Posted by the bench one second less than 72 hours before BOOKED_AT, as pool 1.
  const LATEST_AT = BOOKED_AT - PUBLIC + 1;
  const A_WEEK_LATER = LATEST_AT + 7 * DAY;
  // 24 riders and 20 drivers, nobody in both: two may join and two may leave each list.
  let riders: PublicKey[];
  let drivers: PublicKey[];
  const discard = (epoch: number) => b.closePool(epoch, null, operator);
  const account = async (epoch: number) => (await b.context.banksClient.getAccount(b.pool(epoch)))!;
  const read = async (epoch: number) => Buffer.from((await account(epoch)).data);
  const saved = new Map<number, Awaited<ReturnType<typeof account>>>();

  before(async () => {
    await b.start({ riders: b.newPeople(24), drivers: b.newPeople(20) });
    const keys = (await read(1)).subarray(-32 * 44);
    const all = Array.from({ length: 44 }, (_, i) => new PublicKey(keys.subarray(32 * i, 32 * i + 32)));
    [riders, drivers] = [all.slice(0, 24), all.slice(24)];
    for (const epoch of [0, 1]) saved.set(epoch, await account(epoch));
  });

  // Every test starts right after pool 1 was posted, with no draft, whatever the one before left behind.
  // Its keys are its own too, so it does the same alone.
  beforeEach(async function () {
    b.nameBytes(this.currentTest!.title);
    for (const [epoch, info] of saved) b.context.setAccount(b.pool(epoch), info);
    for (const epoch of [2, 3]) await b.removePool(epoch);
    b.writeJuryConfig();
    await b.at(LATEST_AT);
  });

  // Lists that wait for the approver as pool 2, and what the approver signs for.
  async function waiting(lists: Lists = [b.changed(riders, 2, 2), b.changed(drivers, 1, 2)]): Promise<{ lists: Lists; content: Buffer }> {
    await b.draft(2, ...lists);
    await b.submitPool(2);
    return { lists, content: b.content(2, ...lists) };
  }

  async function posted(): Promise<{ lists: Lists; content: Buffer }> {
    const next = await waiting();
    await b.at(A_WEEK_LATER);
    await b.approvePool(2, next.content);
    return next;
  }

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
      await discard(2);
      await b.draft(2, riders.slice(0, 19), drivers);
      await refused(b.submitPool(2), 'PoolTooSmall');
    });

    it('only the operator throws a draft away, also a submitted one; its rent goes back to the payer', async () => {
      await waiting();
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
      await submitted([b.changed(riders, 2, 2), b.changed(drivers, 2, 2)]);
      await submitted([b.changed(riders, 0, 2), b.changed(drivers, 0, 2)]);
      const tooFast: Lists[] = [
        [b.changed(riders, 3, 0), drivers],
        [b.changed(riders, 0, 3), drivers],
        [riders, b.changed(drivers, 3, 3)],
        [riders, b.changed(drivers, 0, 3)],
        // Nobody joins one list for the other's share.
        [riders, b.changed(drivers, 1, 3)],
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

    it('somebody may be in both lists, counts in each, and cannot be added to a list twice', async () => {
      const [both] = drivers;
      const withBoth = sorted([...riders, both]);
      const { content } = await waiting([withBoth, drivers]);
      await b.at(A_WEEK_LATER);
      await b.approvePool(2, content);
      // A move to the riders, who have this person already.
      await b.startPool(3);
      await refused(b.addToPool(3, 'riders', sorted([...withBoth, both])), 'InvalidList');
      await discard(3);
      // Leaving the drivers only.
      await b.draft(3, withBoth, b.changed(drivers, 1, 1));
      await b.submitPool(3);
      const pool = await b.jury.account.pool.fetch(b.pool(3));
      expect([pool.keptRiders, pool.keptDrivers]).to.deep.equal([25, 19]);
    });

    it('is measured against the latest posted lists, not against others the caller names', async () => {
      await b.startPool(2);
      const add = (previous: PublicKey | null) => b.addToPool(2, 'riders', riders.slice(0, 1), operator, previous);
      const wrong = [b.pool(0), null, b.pool(2)];
      for (const previous of wrong) await refused(add(previous), 'WrongPreviousPool');
      const copy = b.nextKeypair().publicKey;
      b.context.setAccount(copy, { lamports: 1_000_000_000, data: await read(1), owner: SystemProgram.programId, executable: false });
      await refused(add(copy), 'AccountOwnedByWrongProgram');
      await b.addToPool(2, 'riders', riders);
      await b.addToPool(2, 'drivers', drivers);
      for (const previous of wrong) await refused(b.submitPool(2, operator, previous), 'WrongPreviousPool');
      await b.submitPool(2);
      const content = b.content(2, riders, drivers);
      await b.at(A_WEEK_LATER);
      for (const previous of wrong) await refused(b.approvePool(2, content, approver, previous), 'WrongPreviousPool');
      await b.approvePool(2, content);
    });

    it('who leaves and who joins may sort anywhere: only their number counts', async () => {
      const reversed = (keys: PublicKey[]) => [...keys].reverse();
      for (const place of PLACES) {
        for (const from of ['first', 'last']) {
          // changed() takes people off the front; for the last ones, the list is cut at its other end.
          const change = (keys: PublicKey[], n: number) => {
            const newcomers = b.changed(keys, 0, n, place).filter((key) => !keys.includes(key));
            return sorted([...(from === 'first' ? keys : reversed(keys)).slice(n), ...newcomers]);
          };
          await submitted([change(riders, 2), change(drivers, 2)]);
          await submitted([change(riders, 3), drivers], 'TooManyChanges');
          await submitted([riders, change(drivers, 3)], 'TooManyChanges');
        }
      }
    });

    it('several drafts do not add up: each is compared with the posted lists, and waits its own week', async () => {
      const { lists } = await posted();
      const [latest, others] = lists;
      for (const place of PLACES) {
        const once = b.changed(latest, 2, 2, place);
        await b.draft(3, once, others);
        await b.submitPool(3);
        await refused(b.approvePool(3, b.content(3, once, others)), 'TooEarly');
        await discard(3);
        // Another tenth on top of the draft that was thrown away: two more of the posted people go.
        const isPosted = (key: PublicKey) => latest.some((k) => k.equals(key));
        const stayed = once.filter(isPosted);
        const newcomers = once.filter((key) => !isPosted(key));
        await b.draft(3, sorted([...b.changed(stayed, 2, 2, place), ...newcomers]), others);
        await refused(b.submitPool(3), 'TooManyChanges');
        await discard(3);
        // Two others in place of the draft's newcomers are no further change.
        await b.draft(3, b.changed(stayed, 0, 2, place), others);
        await b.submitPool(3);
        await discard(3);
      }
    });
  });

  describe('the second signature', () => {
    it('nobody but the approver can approve, and only what the operator has submitted', async () => {
      const lists: Lists = [riders, drivers];
      const content = b.content(2, ...lists);
      await b.at(A_WEEK_LATER);
      await b.draft(2, ...lists);
      for (const early of [content, Buffer.alloc(32)]) await refused(b.approvePool(2, early), 'WrongContent');
      await b.submitPool(2);
      const pool = await b.jury.account.pool.fetch(b.pool(2));
      expect(pool.postedAt.toNumber(), 'submitting posts nothing').to.equal(0);
      for (const other of [operator, b.admin, attacker]) await refused(b.approvePool(2, content, other), 'Unauthorized');
      await b.approvePool(2, content);
    });

    it('nothing changes between submitting and approving', async () => {
      await waiting();
      const before = await read(2);
      await refused(b.addToPool(2, 'drivers', keysOf(b.newPeople(1))), 'PoolSubmitted');
      await refused(b.submitPool(2), 'PoolSubmitted');
      expect((await read(2)).equals(before)).to.equal(true);
    });

    it('an approval fits one content only: number, lists, their split and the eligibility statement', async () => {
      const { lists, content } = await waiting();
      const [newRiders, newDrivers] = lists;
      await b.at(A_WEEK_LATER);
      const others = [
        b.content(1, ...lists),
        b.content(2, riders, drivers),
        b.content(2, newRiders.slice(0, -1), [newRiders[newRiders.length - 1], ...newDrivers]),
        b.content(2, newRiders, newDrivers, Buffer.alloc(32)),
        Buffer.alloc(32),
      ];
      for (const other of others) await refused(b.approvePool(2, other), 'WrongContent');
      await b.approvePool(2, content);
    });

    it('an approval signed for one draft is useless for the next one', async () => {
      const { lists, content } = await waiting();
      await discard(2);
      await waiting([lists[0], b.changed(drivers, 1, 2)]);
      await b.at(A_WEEK_LATER);
      await refused(b.approvePool(2, content), 'WrongContent');
    });

    it('an operator who was replaced gets nothing through, even with the approver', async () => {
      const { content } = await waiting();
      await b.at(A_WEEK_LATER);
      b.writeJuryConfig(2, 0, { operator: b.nextKeypair().publicKey });
      await refused(b.approvePool(2, content), 'Unauthorized');
    });

    it('takes effect when the approver signs, a week after the last posting at the earliest', async () => {
      // Submitted before the week was over; that alone does not help.
      const { lists, content } = await waiting();
      await b.at(A_WEEK_LATER - 1);
      await refused(b.approvePool(2, content), 'TooEarly');
      await b.at(A_WEEK_LATER);
      await b.approvePool(2, content);
      const pool = await b.jury.account.pool.fetch(b.pool(2));
      expect([pool.epoch, pool.postedAt].map(Number)).to.deep.equal([2, A_WEEK_LATER]);
      expect([pool.riders, pool.drivers, pool.keptRiders, pool.keptDrivers]).to.deep.equal([24, 21, 22, 19]);
      expect(String(pool.operator)).to.equal(String(operator.publicKey));
      expect([pool.eligibility, pool.content].map((h: number[]) => Buffer.from(h).toString('hex'))).to.deep.equal(
        [ELIGIBILITY, content].map((h) => h.toString('hex')),
      );
      const stored = Buffer.concat([...lists[0], ...lists[1]].map((key) => key.toBuffer()));
      expect((await read(2)).subarray(-stored.length).equals(stored)).to.equal(true);
      const config = await b.jury.account.juryConfig.fetch(b.configAddress());
      expect(config.poolsPosted.toNumber()).to.equal(3);
    });
  });

  describe('once posted', () => {
    it('nothing changes after posting, not even with both signatures', async () => {
      const { content } = await posted();
      const before = await read(2);
      await refused(b.addToPool(2, 'drivers', keysOf(b.newPeople(1))), 'PoolSubmitted');
      await refused(b.submitPool(2), 'PoolSubmitted');
      await refused(b.approvePool(2, content), 'PoolPosted');
      await refused(discard(2), 'TooEarly');
      expect((await read(2)).equals(before)).to.equal(true);
    });

    it('old lists stay for 30 days after the next ones took over, then close in order, rent to the payer', async () => {
      await posted();
      const tookOver = LATEST_AT + PUBLIC;
      await b.at(tookOver + 30 * DAY - 1);
      await refused(b.closePool(0, 1), 'TooEarly');
      await b.wait(1);
      await refused(b.closePool(0, null), 'TooEarly');
      await refused(b.closePool(0, 2), 'TooEarly');
      await refused(b.closePool(0, 1, attacker, attacker.publicKey), 'Unauthorized');
      // Pool 1 was replaced long enough ago too, but pool 0 is still there.
      await b.wait(8 * DAY);
      await refused(b.closePool(1, 2), 'TooEarly');
      const [before, rent] = [await b.lamports(payer.publicKey), await b.lamports(b.pool(0))];
      await b.closePool(0, 1);
      expect((await b.lamports(payer.publicKey)) - before).to.equal(rent);
      expect(await b.exists(b.pool(0))).to.equal(false);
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
    const lists = { riders: b.newPeople(COUNT), drivers: b.newPeople(COUNT) };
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

    await b.draft(2, b.changed(now, 100, 100), b.changed(then, 100, 100));
    const { units } = await b.submitPool(2);
    console.log(`      submitting 1,000 + 1,000 people takes ${units} compute units`);
    expect(units).to.be.lessThan(100_000);
    await b.closePool(2, null, operator);
    await b.draft(2, now, b.changed(then, 101, 101));
    await b.refusedByJury(b.submitPool(2), 'TooManyChanges');
  });
});
