// Serves an exported web build. Usage: node scripts/serve.mjs [port] [folder]
// This computer only, unless HOST=0.0.0.0 opens it to your network (to try it on a phone).
// Unknown paths without a file extension get index.html, because the app does its own routing.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const port = Number(process.argv[2] ?? 8080);
const root = resolve(process.argv[3] ?? 'dist');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.map': 'application/json', '.wasm': 'application/wasm', '.pbf': 'application/x-protobuf',
};

const fileAt = (path) => {
  const full = normalize(join(root, path));
  if (full !== root && !full.startsWith(root + sep)) return null;
  try { return statSync(full).isFile() ? full : null; } catch { return null; }
};

createServer((req, res) => {
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400).end(); return; }
  const file = fileAt(path) ?? (extname(path) ? null : fileAt('/index.html'));
  if (!file) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
  const hashed = path.startsWith('/_expo/static/') || path.startsWith('/assets/');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' });
  if (req.method === 'HEAD') res.end(); else createReadStream(file).pipe(res);
}).listen(port, process.env.HOST ?? '127.0.0.1', () => console.log(`http://localhost:${port} serving ${root}`));
