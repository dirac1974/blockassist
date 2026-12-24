import { afterEach, describe, expect, it } from 'vitest';
import { openPhone, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());

describe('the clock', () => {
  it('goes on by itself: the driver says yes and arrives while nobody asks for anything', async () => {
    phone = await openPhone({}, 7, true);
    await phone.town.practice({ speed: 60 });
    const id = await phone.book();
    let after = 0;
    const heard: string[] = [];
    for (const until = Date.now() + 20_000; !heard.includes('drives') && Date.now() < until;) {
      const news = await phone.town.news({ after, wait: true });
      after = news.n;
      heard.push(...news.items.map((i) => i.what));
    }
    expect(heard).toEqual(['drives']);
    for (const until = Date.now() + 20_000; (await phone.ride(id)).state !== 'arrived' && Date.now() < until;) after = (await phone.town.news({ after, wait: true })).n;
    expect((await phone.ride(id)).state).toBe('arrived');
  });

  it('is never ahead of something that is still to happen, and never goes back', async () => {
    phone = await openPhone();
    const id = await phone.book();
    let last = 0;
    for (let i = 0; i < 60; i++) {
      const { clock } = await phone.town.news({ after: 0, wait: false });
      expect(clock.now).toBeGreaterThanOrEqual(last);
      if (clock.until !== null) expect(clock.now).toBeLessThanOrEqual(clock.until);
      last = clock.now;
      await phone.pass(1);
    }
    expect((await phone.ride(id)).acceptedAt! * 1000).toBeLessThan(last);
  });

  it('starts 60 days ago, by whole days, so that screens show today', async () => {
    phone = await openPhone({}, 7, true);
    const { screenOffset, clock } = phone.info;
    expect(screenOffset % (24 * 3600 * 1000)).toBe(0);
    expect(Math.abs(clock.now + screenOffset - Date.now())).toBeLessThan(5000);
  });

  it('runs at normal speed while a request waits for an answer', async () => {
    phone = await openPhone();
    await phone.town.practice({ speed: 60 });
    await phone.town.online({ on: true, at: [-115.15, 36.12] });
    while ((await phone.said('request')).length === 0) await phone.pass(1);
    expect((await phone.town.news({ after: 0, wait: false })).clock).toMatchObject({ rate: 1, speed: 60 });
  });
});
