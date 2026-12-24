import { it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createLink } from '../../src/adapters/town/link';
import { begun, book, until } from './phone';
it('x', { timeout: 90000 }, async () => {
  for (let person = 0; person < 6; person++) {
    let t0 = Date.now(); let lines: string[] = [];
    const link = createLink(process.env.TOWN_URL!, async (u, init) => {
      const { call, ask } = JSON.parse(init.body);
      const n = lines.push(`${Date.now() - t0} > ${call} ${call === 'accounts' ? ask.keys.length : ''}`);
      const r = await (await fetch(u, init)).json();
      lines.push(`${Date.now() - t0} < ${n} ${call} ${call === 'news' ? JSON.stringify(r).slice(0, 220) : ''}`);
      return { json: async () => r };
    });
    const s = await begun({ link });
    s.practice!.setSpeed(60);
    await until(() => s.practice!.speed() === 60);
    lines = []; t0 = Date.now();
    const r = await book(s);
    lines.push(`${Date.now() - t0} BOOKED ${r.state} ${s.network.ride(r.id)!.state}`);
    s.stop();
    appendFileSync('dbg.log', lines.join('\n') + '\n=====\n');
  }
});
