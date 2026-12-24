// npm run town [port]
import { fileURLToPath } from 'node:url';
import { readPrograms } from './programs';
import { serve } from './server';
import { createService, MOST_TOWNS } from './service';

const port = Number(process.argv[2] ?? 8230);
const most = Number(process.env.TOWN_MOST ?? MOST_TOWNS);
const app = process.env.TOWN_APP ?? fileURLToPath(new URL('../../app/dist', import.meta.url));

try {
  const service = createService(readPrograms(), { most });
  await serve(service, port, app);
  console.log(`\nThe town is running on this computer only. Open http://localhost:${port}`);
  console.log('Test keys and test dollars. Everything is gone when you stop it with Ctrl+C.\n');
  const stop = (): void => { void service.stop().then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(`\n${code === 'EADDRINUSE' ? `Port ${port} is taken by another program. Try: npm run town -- ${port + 1}` : message}\n`);
  process.exit(1);
}
