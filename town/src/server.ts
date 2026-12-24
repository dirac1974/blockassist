import { statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { readQuestion } from './asks';
import type { Service } from './service';

const MOST_BYTES = 2_000_000;
const PATIENCE = 10_000; // for a whole question to arrive. An answer may take longer: news waits
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.map': 'application/json', '.wasm': 'application/wasm', '.pbf': 'application/x-protobuf',
};
const NO_APP = `<!doctype html><meta charset="utf-8"><title>The town is running</title>
<h1>The town is running, but the app is not built yet.</h1><p>In the folder "app", run: npm run build:web</p>`;

/**
 * Another website open in the same browser can send requests to this computer too, but it cannot hide where it comes
 * from: the browser names the page's own address in Origin. A name that was pointed at this computer to get around that
 * shows in Host. Scripts and tests send no Origin.
 */
function isFromHere(request: IncomingMessage, port: number): boolean {
  const { host, origin } = request.headers;
  const site = request.headers['sec-fetch-site'];
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  if (origin !== undefined && origin !== `http://${host}`) return false;
  return site === undefined || site === 'same-origin' || site === 'none';
}

async function bodyOf(request: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length;
    if (size <= MOST_BYTES) parts.push(part);
  }
  return size <= MOST_BYTES ? Buffer.concat(parts).toString('utf8') : null;
}

/** The app and its town under one address, on this computer only. There is no way to open it to the network. */
export function serve(service: Service, port: number, app: string, patience = PATIENCE): Promise<Server> {
  const root = resolve(app);
  const fileAt = (path: string): string | null => {
    const full = normalize(join(root, path));
    if (full !== root && !full.startsWith(root + sep)) return null;
    try { return statSync(full).isFile() ? full : null; } catch { return null; }
  };

  async function town(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const json = (status: number, value: unknown): void => {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value));
    };
    const refuse = (status: number): void => json(status, { error: { code: 'bad_request' } });
    if (request.method !== 'POST') return refuse(405);
    if (request.headers['content-type'] !== 'application/json') return refuse(415);
    const body = await bodyOf(request);
    const question = body === null ? null : readQuestion(body);
    if (!question) return refuse(400);
    json(200, await service.ask(question));
  }

  async function file(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405).end(); return; }
    const found = fileAt(path) ?? (extname(path) ? null : fileAt('/index.html'));
    if (!found) {
      if (extname(path)) response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      else response.writeHead(200, { 'content-type': TYPES['.html'] }).end(NO_APP);
      return;
    }
    let opened;
    try {
      opened = await open(found);
    } catch {
      response.writeHead(500, { 'content-type': 'text/plain' }).end('This file of the app could not be read. Another program may be using it. Try again.');
      return;
    }
    await using handle = opened;
    const lasting = path.startsWith('/_expo/static/') || path.startsWith('/assets/');
    response.writeHead(200, { 'content-type': TYPES[extname(found)] ?? 'application/octet-stream', 'cache-control': lasting ? 'public, max-age=31536000, immutable' : 'no-cache' });
    if (request.method === 'HEAD') response.end();
    else await pipeline(handle.createReadStream({ autoClose: false }), response);
  }

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const bound = (server.address() as { port: number }).port;
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('x-frame-options', 'DENY');
    response.setHeader('cross-origin-resource-policy', 'same-origin');
    response.setHeader('referrer-policy', 'same-origin');
    let path: string;
    try { path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname); } catch { response.writeHead(400).end(); return; }
    if (path === '/town') {
      if (!isFromHere(request, bound)) { response.writeHead(403).end(); return; }
      await town(request, response);
    } else {
      await file(request, response, path);
    }
  }

  // Every ride of everybody here ends with this process, so whatever goes wrong with one request stays with it.
  const server = createServer({ requestTimeout: patience, headersTimeout: patience, connectionsCheckingInterval: Math.min(1000, patience) }, (request, response) => {
    for (const side of [request, response]) side.on('error', () => {});
    answer(request, response).catch(() => { response.destroy(); });
  });
  return new Promise((done, failed) => {
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => done(server));
  });
}
