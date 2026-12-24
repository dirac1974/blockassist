import { request as ask, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readPrograms } from '../src/programs';
import { serve } from '../src/server';
import { createService, type Service } from '../src/service';
import { genesisOf, Keypair } from '../src/solana';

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
      ['tell', { town: 1, id: 'x', ride: me, tell: { what: 'problem', kind: 'unsafe', askedCents: 1, words: null } }],
    ];
    for (const [name, question] of wrong) expect([name, question, (await call(name, question)).status]).toEqual([name, question, 400]);
    expect((await send('/town', 'POST', JSON_TYPE, '{')).status).toBe(400);
    expect((await send('/town', 'POST', JSON_TYPE, ' '.repeat(2_100_000))).status).toBe(400);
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
