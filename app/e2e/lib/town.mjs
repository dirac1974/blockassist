// The test program on this computer, for one journey: the real rides and jury programs, and a town around them that is
// founded for this journey and gone after it. `offline`: it gets no numbers from outside, so no neighbors can be drawn. `twoGroups`: the first neighbors cannot decide. It also serves the build, because the app looks for it under its own address.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

/** Other programs of this computer may have a port already. The next journeys take the ports right after this one, so it goes further. */
async function freePort(port) {
  const free = await new Promise((done) => {
    const probe = createServer().once('error', () => done(false)).listen(port, '127.0.0.1', () => probe.close(() => done(true)));
  });
  return free ? port : freePort(port + 100);
}

export async function startTown({ folder, dist, port: wanted, offline = false, twoGroups = false }) {
  const port = await freePort(wanted);
  let program = null;
  let said = '';
  let away = false;
  async function start() {
    const begins = said.length;
    program = spawn(process.execPath, ['--import', 'tsx', twoGroups ? fileURLToPath(new URL('twoGroups.mjs', import.meta.url)) : 'src/main.ts', String(port)], {
      cwd: folder, env: { ...process.env, TOWN_APP: dist, TOWN_OFFLINE: offline ? 'yes' : '' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stopped = new Promise((_, failed) => program.once('exit', (code) => failed(new Error(`The town stopped (${code}): ${said.trim()}`))));
    stopped.catch(() => {});
    const heard = new Promise((done) => {
      const hear = (chunk) => { said += chunk; if (said.includes('The town is running', begins)) done(); };
      program.stdout.on('data', hear);
      program.stderr.on('data', hear);
    });
    await Promise.race([heard, stopped]);
    away = false;
  }
  await start();
  return {
    url: `http://127.0.0.1:${port}`,
    /** True while a journey has closed the town. A page then cannot reach it, and that is no fault. */
    away: () => away,
    /** Why it stopped by itself: its own record and the chain differ, or a question broke it. Closing is not that. */
    broke: () => said.split('\n').filter((line) => /has stopped: (?!The town is closed)|Error/.test(line)).join(' ').slice(0, 600),
    async ask(call, ask) {
      const answer = await fetch(`http://127.0.0.1:${port}/town`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ call, ask }) });
      const { ok, error } = await answer.json();
      if (error) throw new Error(`the town refused "${call}": ${JSON.stringify(error)}`);
      return ok;
    },
    start, // again, on the same address: another town, which knows nothing of the first
    async stop() {
      away = true;
      if (program.exitCode !== null || program.signalCode !== null) return;
      const gone = new Promise((done) => { program.once('exit', done); });
      program.kill();
      await gone;
    },
  };
}

/** Runs in every page before the app does: this person has already chosen the test program. */
export function chooseTown() {
  if (sessionStorage.getItem('e2e.chosen')) return; // the person may choose again
  sessionStorage.setItem('e2e.chosen', 'yes');
  localStorage.setItem('blockassist-town.on', 'yes');
}

// A ride's account keeps its state in this byte: after the mark, the layout, six keys and the fare.
const STATE_AT = 8 + 1 + 6 * 32 + 8;
const STATES = ['searching', 'on_the_way', 'arrived', 'in_trip', 'ended', 'agreeing', 'panel', 'settled', 'cancelled'];
const HOW = { cancel: 'cancelled', rider: 'all_good', clock: 'auto', agreement: 'agreed', concession: 'conceded', panel: 'panel', fallback: 'fallback' };

/** What journeys ask about a saved ride, told as in practice mode. */
export function savedFromTown(world) {
  if (!world) return null;
  return {
    entries: world.entries.filter((e) => e.account).map(({ id, side, account, driver, announced: { settled } }) => ({
      side,
      ride: {
        id, driver, state: STATES[Buffer.from(account, 'base64')[STATE_AT]],
        settlement: settled && { how: HOW[settled.how], ...(settled.how === 'concession' ? { concededBy: settled.by } : {}), refundCents: settled.riderCents, driverCents: settled.driverCents },
      },
    })),
  };
}

/** A ride's steps and offers. After the state: five times, whether the clock ended it, two times, and three amounts that may be missing. */
function readRide(account) {
  const data = Buffer.from(account, 'base64');
  let at = STATE_AT + 1;
  const time = () => { at += 8; return data.readBigInt64LE(at - 8); };
  const maybe = () => { at += 1; if (data[at - 1] === 0) return null; at += 8; return data.readBigUInt64LE(at - 8); };
  const times = [time(), time(), time(), time(), time()];
  at += 1;
  times.push(time(), time());
  return { state: data[STATE_AT], times, offers: [maybe(), maybe(), maybe()] };
}

/** The rule the app has for the chain, in goesOnFrom: what has happened stays, at the same time, and a ride that is over stays so. */
function rideGoesOn(before, now) {
  if (before === null || before === now) return true;
  if (!now) return false;
  const [a, b] = [readRide(before), readRide(now)];
  return b.state >= a.state && (STATES[a.state] !== 'settled' || b.state === a.state)
    && a.times.every((t, i) => t === 0n || t === b.times[i]) && a.offers.every((o, i) => o === null || b.offers[i] !== null) && (b.offers[2] ?? 0n) >= (a.offers[2] ?? 0n);
}

/** A panel is only filled in: a place that is taken, sealed or opened stays as it is. An empty one holds 0, a vote that is not opened 255. */
const VOTES_AT = 756;
function panelGoesOn(before, now) {
  const [a, b] = [before, now].map((account) => Buffer.from(account, 'base64'));
  return a.every((byte, i) => byte === b[i] || byte === (i >= VOTES_AT && i < VOTES_AT + 5 ? 255 : 0));
}

const stays = (before, now) => !before || JSON.stringify(before) === JSON.stringify(now);

/** One ride of this person, or one case: nothing that was known of it is gone or has gone back. */
const oneGoesOn = (before, now) => now !== undefined && before.side === now.side && rideGoesOn(before.account, now.account)
  && (before.panels ?? []).every((panel, i) => now.panels?.[i] !== undefined && panelGoesOn(panel, now.panels[i]))
  && stays(before.announced?.disputed, now.announced?.disputed) && stays(before.announced?.settled, now.announced?.settled)
  && (now.announced?.offers.length ?? 0) >= (before.announced?.offers.length ?? 0) && (now.said?.length ?? 0) >= (before.said?.length ?? 0)
  && stays(before.noDraw, now.noDraw) && stays(before.ballot, now.ballot)
  && (!before.file || !!now.file) && (!before.left || now.left || !!now.ballot) && (!before.closed || !!now.closed);

const known = ({ account, panels, announced, said, noDraw, ballot, file, left, closed }) => JSON.stringify([account, panels, announced, said, noDraw, ballot, file, left, closed]);

/** Whether a ride or a case has gone on between two looks at what the phone keeps, or a new one has come, and everything from before is still there. */
export function wentOn(before, now) {
  const [a, b] = [before, now].map((world) => [world?.entries ?? [], world?.cases ?? []]);
  const pairs = a.flatMap((before, i) => before.map((one) => [one, b[i].find((other) => other.id === one.id)]));
  const more = b.some((all, i) => all.length > a[i].length);
  return pairs.every(([one, other]) => oneGoesOn(one, other)) && (more || pairs.some(([one, other]) => known(one) !== known(other)));
}
