// npm run town [port]
import { fileURLToPath } from 'node:url';
import { noBeacons } from './beacons';
import { readPrograms } from './programs';
import { serve } from './server';
import { createService, MOST_TOWNS } from './service';

const port = Number(process.argv[2] ?? 8230);
const most = Number(process.env.TOWN_MOST ?? MOST_TOWNS);
const app = process.env.TOWN_APP ?? fileURLToPath(new URL('../../app/dist', import.meta.url));

try {
  const offline = !!process.env.TOWN_OFFLINE; // to see what happens without neighbors
  const service = createService(readPrograms(), { most, ...(offline ? { beacons: noBeacons } : {}) });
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
