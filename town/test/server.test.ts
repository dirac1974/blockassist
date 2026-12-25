import { request as ask, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { connect } from 'node:net';
import { spawn } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readPrograms } from '../src/programs';
import { serve } from '../src/server';
import { createService, type Service } from '../src/service';
import { genesisOf, Keypair } from '../src/solana';
import { openPhone } from './phone';

let server: Server;
let service: Service;
let port: number;
const folder = mkdtempSync(join(tmpdir(), 'town-app-'));
const app = join(folder, 'dist');

beforeAll(async () => {
  mkdirSync(app);
  writeFileSync(join(folder, 'secret.json'), 'secret');
  writeFileSync(join(app, 'index.html'), '<title>app</title>');
  service = createService(readPrograms());
  server = await serve(service, 0, app);
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await service.stop();
  server.close();
  rmSync(folder, { recursive: true });
});

interface Answer { status: number; headers: Record<string, unknown>; body: string }
const JSON_TYPE = { 'content-type': 'application/json' };
const send = (path: string, method: string, headers: Record<string, string>, body = ''): Promise<Answer> => new Promise((done, failed) => {
  const r = ask({ host: '127.0.0.1', port, path, method, headers }, (response) => {
    let text = '';
    response.on('data', (d) => { text += d; }).on('end', () => done({ status: response.statusCode!, headers: response.headers, body: text }));
  });
  r.on('error', failed);
  r.end(body);
});
const call = (name: string, question: unknown, headers: Record<string, string> = {}) => send('/town', 'POST', { ...JSON_TYPE, ...headers }, JSON.stringify({ call: name, ask: question }));
const hello = (headers: Record<string, string>) => call('hello', {}, headers).then((a) => a.status);

describe('who may talk to the town', () => {
  it('listens on this computer only', () => expect((server.address() as AddressInfo).address).toBe('127.0.0.1'));

  it('its own page, by either name of this computer, and scripts', async () => {
    expect(await hello({})).toBe(200);
    for (const name of ['localhost', '127.0.0.1']) {
      const host = `${name}:${port}`;
      expect(await hello({ host, origin: `http://${host}`, 'sec-fetch-site': 'same-origin' })).toBe(200);
    }
  });

  it('no other website, whatever it tries', async () => {
    const host = `localhost:${port}`;
    const tries: Record<string, string>[] = [
      { origin: 'https://example.com' }, { origin: 'null' }, { origin: `http://localhost:${port + 1}`, host }, { origin: `https://${host}`, host },
      { origin: `http://127.0.0.1:${port}`, host }, { host: `example.com:${port}` }, { host: 'localhost' }, { host: `localhost.example.com:${port}` },
      { host: `example.com:${port}`, origin: `http://example.com:${port}` }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' },
    ];
    for (const headers of tries) expect([headers, await hello(headers)]).toEqual([headers, 403]);
    const preflight = await send('/town', 'OPTIONS', { origin: 'https://example.com', 'access-control-request-method': 'POST' });
    expect(preflight.status).toBe(403);
    expect(Object.keys(preflight.headers).filter((h) => h.startsWith('access-control'))).toEqual([]);
  });

  it('not with what a plain form can send', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'application/json; charset=utf-8']) {
      expect((await call('hello', {}, { 'content-type': type })).status).toBe(415);
    }
    expect((await send('/town', 'GET', {})).status).toBe(405);
  });
});

describe('what it answers', () => {
  it('refuses what is not a call in its exact shape', async () => {
    const me = Keypair.generate().publicKey.toBase58();
    const wrong: [string, unknown][] = [
      ['nothing', {}], ['constructor', {}], ['__proto__', {}], ['join', {}], ['join', { me: 'me' }], ['join', { me: `${me}11` }], ['join', null], ['join', [me]],
      ['accounts', { town: 1, keys: Array(21).fill(me) }], ['accounts', { town: -1, keys: [] }], ['accounts', { town: 1.5, keys: [] }],
      ['send', { town: 1, message: '!!', signature: '' }], ['practice', { town: 1, speed: 1000 }], ['news', { town: 1, after: 0 }],
      ['tell', { town: 1, id: 'x', ride: me, tell: { what: 'constructor' } }], ['tell', { town: 1, id: 'x', ride: me, tell: { what: 'words', text: 'x'.repeat(2001) } }],
      ['tell', { town: 1, id: 'x', ride: me, tell: { what: 'problem', kind: 'unsafe', askedCents: 1, words: null } }], ['tell', { town: 1, id: 'x', ride: me, tell: { what: 'unsafe' } }], // nobody tells the town that somebody felt in danger
    ];
    for (const [name, question] of wrong) expect([name, question, (await call(name, question)).status]).toEqual([name, question, 400]);
    expect((await send('/town', 'POST', JSON_TYPE, '{')).status).toBe(400);
    const long = (length: number): string => JSON.stringify({ call: 'hello', ask: {} }).padEnd(length, ' ');
    expect((await send('/town', 'POST', JSON_TYPE, long(1_900_000))).status).toBe(200);
    expect((await send('/town', 'POST', JSON_TYPE, long(2_100_000))).status).toBe(400);
    expect(JSON.parse((await call('blockhash', { town: 1 })).body)).toEqual({ error: { code: 'no_town' } });
  });

  it('founds one town for each person, and finds it again', async () => {
    const [a, b] = [Keypair.generate().publicKey.toBase58(), Keypair.generate().publicKey.toBase58()];
    const join_ = async (me: string) => JSON.parse((await call('join', { me })).body).ok;
    const [first, again, second] = [await join_(a), await join_(a), await join_(b)];
    expect(first.genesis).toBe(genesisOf(first.number));
    expect([again.number, again.mint]).toEqual([first.number, first.mint]);
    expect(second.number).not.toBe(first.number);
    expect(second.mint).not.toBe(first.mint);
  });

  it('news waits, and comes as soon as there is some', async () => {
    const me = Keypair.generate().publicKey.toBase58();
    const town = JSON.parse((await call('join', { me })).body).ok.number;
    const { n } = JSON.parse((await call('news', { town, after: 0, wait: false })).body).ok;
    const started = Date.now();
    const waiting = call('news', { town, after: n, wait: true });
    await new Promise((r) => setTimeout(r, 200));
    await call('addDollars', { town, cents: 500 });
    const news = JSON.parse((await waiting).body).ok;
    expect(news.n).toBeGreaterThan(n);
    expect(news.changed.length).toBeGreaterThan(0);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('serves the app from the same address, and nothing outside its folder', async () => {
    expect((await send('/ride/abc', 'GET', {})).body).toContain('<title>app</title>');
    for (const path of ['/..%2fsecret.json', '/..%5csecret.json', '/../secret.json', '/a/..%2f..%2fsecret.json']) expect([path, (await send(path, 'GET', {})).status]).toEqual([path, 404]);
    expect((await send('/', 'GET', {})).headers['x-frame-options']).toBe('DENY');
  });
});

describe('one bad request does not end the town of everybody', () => {
  it.runIf(process.platform === 'win32')('a file of the app that another program has locked', async () => {
    const page = join(app, 'index.html');
    const lock = spawn('powershell', ['-NoProfile', '-Command', "$f = [IO.File]::Open($env:LOCKED, 'Open', 'ReadWrite', 'None'); 'locked'; [Console]::In.ReadLine() | Out-Null; $f.Close()"], { env: { ...process.env, LOCKED: page } });
    await new Promise<void>((done, failed) => { lock.stdout.once('data', () => done()); lock.once('error', failed); lock.once('exit', () => failed(new Error('not locked'))); });
    const answer = await send('/', 'GET', {});
    expect([answer.status, answer.body]).toEqual([500, expect.stringContaining('could not be read')]);
    expect(await hello({})).toBe(200);
    const over = new Promise((done) => { lock.once('exit', done); });
    lock.stdin.end('\n');
    await over;
    expect((await send('/', 'GET', {})).status).toBe(200);
  }, 20_000);

  it.runIf(process.platform !== 'win32')('a file of the app that may not be read', async () => {
    chmodSync(join(app, 'index.html'), 0);
    const answer = await send('/', 'GET', {});
    chmodSync(join(app, 'index.html'), 0o644);
    expect([answer.status, answer.body]).toEqual([500, expect.stringContaining('could not be read')]);
    expect(await hello({})).toBe(200);
  });

  it('a page that goes away in the middle of a file', async () => {
    writeFileSync(join(app, 'big.js'), Buffer.alloc(8_000_000, 65));
    for (let i = 0; i < 5; i++) {
      await new Promise<void>((done) => {
        const socket = connect(port, '127.0.0.1', () => socket.write(`GET /big.js HTTP/1.1\r\nHost: localhost:${port}\r\n\r\n`));
        socket.once('data', () => { socket.destroy(); done(); });
        socket.on('error', () => {});
      });
    }
    expect((await send('/big.js', 'GET', {})).body).toHaveLength(8_000_000);
  });

  it('a question that never ends is cut off, and one that waits for its answer is not', async () => {
    const slow = await serve(service, 0, app, 700);
    const at = (slow.address() as AddressInfo).port;
    const started = Date.now();
    const said = await new Promise<string>((done) => {
      let text = '';
      const socket = connect(at, '127.0.0.1', () => socket.write(`POST /town HTTP/1.1\r\nHost: localhost:${at}\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{`));
      const drip = setInterval(() => socket.write(' '), 100);
      socket.on('data', (d) => { text += String(d); }).on('error', () => {}).on('close', () => { clearInterval(drip); done(text); });
    });
    expect(said).toMatch(/^$|^HTTP\/1\.1 408 /); // Windows may drop the last words of a closed connection
    expect(Date.now() - started).toBeLessThan(5000);

    const town = JSON.parse((await call('join', { me: Keypair.generate().publicKey.toBase58() })).body).ok.number;
    const { n } = JSON.parse((await call('news', { town, after: 0, wait: false })).body).ok;
    const waiting = fetch(`http://127.0.0.1:${at}/town`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ call: 'news', ask: { town, after: n, wait: true } }) });
    await new Promise((r) => setTimeout(r, 1500));
    await call('addDollars', { town, cents: 500 });
    expect((await waiting).status).toBe(200);
    slow.close();
    slow.closeAllConnections();
  }, 15_000);
});

describe('how many people it takes', () => {
  const someone = (): string => Keypair.generate().publicKey.toBase58();
  type Joined = { ok: { number: number } } | { error: { code: string } };

  it('ends the town used longest ago, but none with an open ride or an open app; the next one hears that it is full', async () => {
    const small = createService(readPrograms(), { most: 3 });
    const join_ = async (me: string): Promise<Joined> => small.ask({ call: 'join', ask: { me } }) as never;
    const number = async (me: string): Promise<number> => { const j = await join_(me); if ('error' in j) throw new Error(j.error.code); return j.ok.number; };
    const isThere = async (town: number): Promise<boolean> => 'ok' in await small.ask({ call: 'blockhash', ask: { town } });
    const [first, second, third] = [await number(someone()), await number(someone()), await number(someone())];
    await isThere(first); // now the second has been idle for the longest time
    const fourth = await number(someone());
    expect([await isThere(first), await isThere(second), await isThere(third), await isThere(fourth)]).toEqual([true, false, true, true]);

    // All three apps are open: each waits for news. Nobody is thrown out.
    const waiting = [];
    for (const town of [first, third, fourth]) {
      const { ok: { n } } = await small.ask({ call: 'news', ask: { town, after: 0, wait: false } }) as { ok: { n: number } };
      waiting.push(small.ask({ call: 'news', ask: { town, after: n, wait: true } }));
    }
    expect(await join_(someone())).toEqual({ error: { code: 'full' } });
    for (const town of [first, third, fourth]) expect(await isThere(town)).toBe(true);
    await small.stop();
    await Promise.all(waiting);
  }, 20_000);

  it('a town with an open ride is not ended, however long nobody has used it', async () => {
    const small = createService(readPrograms(), { most: 2 });
    const number = async (me: string): Promise<number> => (await small.ask({ call: 'join', ask: { me } }) as { ok: { number: number } }).ok.number;
    const [driving, idle] = [await number(someone()), await number(someone())];
    await small.ask({ call: 'practice', ask: { town: driving, speed: 60 } });
    await small.ask({ call: 'online', ask: { town: driving, on: true, at: [-115.15, 36.12] } });
    for (let asked = false; !asked;) {
      const { ok } = await small.ask({ call: 'news', ask: { town: driving, after: 0, wait: false } }) as { ok: { items: { what: string }[] } };
      asked = ok.items.some((i) => i.what === 'request'); // a rider has booked this person and waits
      await new Promise((r) => setTimeout(r, 20));
    }
    await small.ask({ call: 'blockhash', ask: { town: idle } }); // used later than the other
    await number(someone());
    expect(['ok' in await small.ask({ call: 'blockhash', ask: { town: driving } }), 'ok' in await small.ask({ call: 'blockhash', ask: { town: idle } })]).toEqual([true, false]);
    await small.stop();
  }, 20_000);

  it('sixteen at the same moment: twelve get a town and four hear that it is full', async () => {
    const all = createService(readPrograms());
    const joined = await Promise.all(Array.from({ length: 16 }, () => all.ask({ call: 'join', ask: { me: someone() } }) as Promise<Joined>));
    expect(joined.filter((j) => 'ok' in j)).toHaveLength(12);
    expect(joined.filter((j) => 'error' in j)).toEqual(Array(4).fill({ error: { code: 'full' } }));
    await all.stop();
  }, 40_000);

  it('a test gives its town back, also with a ride under way; a town for people does not let anybody end one', async () => {
    const [forTests, forPeople] = [createService(readPrograms(), { most: 1, forTests: true }), createService(readPrograms(), { most: 1 })];
    const drive = async (service: Service): Promise<number> => {
      const { ok: { number } } = await service.ask({ call: 'join', ask: { me: someone() } }) as { ok: { number: number } };
      await service.ask({ call: 'online', ask: { town: number, on: true, at: [-115.15, 36.12] } });
      for (let asked = false; !asked; await new Promise((r) => setTimeout(r, 20))) {
        await service.ask({ call: 'practice', ask: { town: number, speed: 60 } });
        const { ok } = await service.ask({ call: 'news', ask: { town: number, after: 0, wait: false } }) as { ok: { items: { what: string }[] } };
        asked = ok.items.some((i) => i.what === 'request');
      }
      return number;
    };
    const full = { error: { code: 'full' } };
    const kept = await drive(forPeople);
    expect(await forPeople.ask({ call: 'leave', ask: { town: kept } })).toEqual({ error: { code: 'not_now' } });
    expect(await forPeople.ask({ call: 'join', ask: { me: someone() } })).toEqual(full);
    const given = await drive(forTests);
    expect(await forTests.ask({ call: 'join', ask: { me: someone() } })).toEqual(full);
    expect(await forTests.ask({ call: 'leave', ask: { town: given } })).toEqual({ ok: null });
    expect(await forTests.ask({ call: 'blockhash', ask: { town: given } })).toEqual({ error: { code: 'no_town' } });
    expect(await forTests.ask({ call: 'join', ask: { me: someone() } })).toHaveProperty('ok');
    await Promise.all([forTests.stop(), forPeople.stop()]);
  }, 20_000);

  it('a town with an open ride stays', async () => {
    const phone = await openPhone();
    expect(phone.town.hasOpenRides()).toBe(false);
    const id = await phone.takeRide();
    expect(phone.town.hasOpenRides()).toBe(true);
    await phone.act(id, { call: 'confirm' });
    expect(phone.town.hasOpenRides()).toBe(false);
    phone.close();
  });
});

describe('the programs', () => {
  it('starts only with the files of the pinned test run', () => {
    const copy = join(folder, 'programs');
    cpSync(new URL('../programs', import.meta.url), copy, { recursive: true });
    expect(readPrograms(copy).jury.length).toBeGreaterThan(0);
    for (const name of ['rides', 'jury']) {
      const file = join(copy, `${name}.so`);
      const code = readFileSync(file);
      const changed = Buffer.from(code);
      changed[changed.length - 1]! ^= 1;
      writeFileSync(file, changed);
      expect(() => readPrograms(copy)).toThrow(`${name}.so is not the file of the pinned test run`);
      rmSync(file);
      expect(() => readPrograms(copy)).toThrow('npm run programs');
      writeFileSync(file, code);
    }
  });
});
