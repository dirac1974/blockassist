// npm run town [port]
import { fileURLToPath } from 'node:url';
import { LIMIT, MOST_TOWNS } from './limits';

const port = Number(process.argv[2] ?? 8230);
const { TOWN_MOST = String(MOST_TOWNS) } = process.env;
const app = process.env.TOWN_APP ?? fileURLToPath(new URL('../../app/dist', import.meta.url));

try {
  const most = Number(TOWN_MOST);
  if (!Number.isInteger(most) || most < 1) throw new Error(`TOWN_MOST must be a whole number, 1 or more, not "${TOWN_MOST}"`);
  if (most > LIMIT) throw new Error(`TOWN_MOST can be ${LIMIT} at most, not ${TOWN_MOST}: every town runs a chain program of its own`);
  const [{ noBeacons }, { readPrograms }, { serve }, { createService }] = await Promise.all([import('./beacons'), import('./programs'), import('./server'), import('./service')]);
  const offline = !!process.env.TOWN_OFFLINE; // to see what happens without neighbors
  const service = createService(readPrograms(), { most, forTests: !!process.env.TOWN_FOR_TESTS, ...(offline ? { beacons: noBeacons } : {}) });
  await serve(service, port, app);
  console.log(`\nThe town is running on this computer only. Open http://localhost:${port}`);
  if (offline) console.log('TOWN_OFFLINE is set: no neighbors can be drawn, so the 7-day rule decides.');
  console.log('Test keys and test dollars. Everything is gone when you stop it with Ctrl+C.\n');
  const stop = (): void => { void service.stop().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(`\n${code === 'EADDRINUSE' ? `Port ${port} is taken by another program. Try: npm run town -- ${port + 1}` : message}\n`);
  process.exit(1);
}
