// The test program on this computer, for one journey: the real rides and jury programs, and a town around them that is
// founded for this journey and gone after it. It also serves the build, because the app looks for it under its own address.
import { spawn } from 'node:child_process';

export async function startTown({ folder, dist, port }) {
  const town = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts', String(port)], {
    cwd: folder, env: { ...process.env, TOWN_APP: dist }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  const stopped = new Promise((_, failed) => town.once('exit', (code) => failed(new Error(`The town stopped (${code}): ${said.trim()}`))));
  stopped.catch(() => {});
  const heard = new Promise((done) => {
    const hear = (chunk) => { said += chunk; if (said.includes('The town is running')) done(); };
    town.stdout.on('data', hear);
    town.stderr.on('data', hear);
  });
  await Promise.race([heard, stopped]);
  return {
    url: `http://127.0.0.1:${port}`,
    /** Why it stopped by itself: its own record and the chain differ, or a question broke it. Closing is not that. */
    broke: () => said.split('\n').filter((line) => /has stopped: (?!The town is closed)|Error/.test(line)).join(' ').slice(0, 600),
    async stop() {
      if (town.exitCode !== null) return;
      const gone = new Promise((done) => { town.once('exit', done); });
      town.kill();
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
