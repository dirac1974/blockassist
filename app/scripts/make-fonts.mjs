// Atkinson Hyperlegible Next has only a slashed zero, and "$4.10" read as if something were crossed out. This writes
// copies whose zero has the same outline and an open middle; nothing else changes. Run it after updating the font package.
//   node scripts/make-fonts.mjs
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../node_modules/@expo-google-fonts/atkinson-hyperlegible-next/', import.meta.url));
const to = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const ZERO = 19; // its number in the standard list of glyph names. The tabular zero is built from this one.

function readTables(b) {
  return Array.from({ length: b.readUInt16BE(4) }, (_, i) => {
    const at = 12 + i * 16;
    const start = b.readUInt32BE(at + 8);
    return { tag: b.toString('latin1', at, at + 4), data: Buffer.from(b.subarray(start, start + b.readUInt32BE(at + 12))) };
  });
}

/** Which glyph is the zero, and how many there are. */
function findZero(post) {
  const count = post.readUInt16BE(32);
  for (let i = 0; i < count; i++) if (post.readUInt16BE(34 + i * 2) === ZERO) return { zero: i, count };
  throw new Error('the font has no zero');
}

/** The contours of a simple glyph as lists of { x, y, on }. */
function readContours(g) {
  const contours = g.readInt16BE(0);
  if (contours < 1) throw new Error('expected a simple glyph');
  const ends = Array.from({ length: contours }, (_, i) => g.readUInt16BE(10 + i * 2));
  let p = 10 + contours * 2;
  p += 2 + g.readUInt16BE(p);
  const flags = [];
  while (flags.length <= ends.at(-1)) {
    const flag = g[p++];
    flags.push(flag);
    if (flag & 8) for (let again = g[p++]; again > 0; again--) flags.push(flag);
  }
  const axis = (short, same) => {
    let value = 0;
    return flags.map((flag) => {
      if (flag & short) value += flag & same ? g[p++] : -g[p++];
      else if (!(flag & same)) { value += g.readInt16BE(p); p += 2; }
      return value;
    });
  };
  const xs = axis(2, 16);
  const ys = axis(4, 32);
  const points = flags.map((flag, i) => ({ x: xs[i], y: ys[i], on: Boolean(flag & 1) }));
  return ends.map((end, i) => points.slice(i ? ends[i - 1] + 1 : 0, end + 1));
}

function writeContours(contours) {
  const points = contours.flat();
  const head = Buffer.alloc(10 + contours.length * 2 + 2);
  const xs = points.map((q) => q.x);
  const ys = points.map((q) => q.y);
  [contours.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].forEach((v, i) => head.writeInt16BE(v, i * 2));
  let end = -1;
  contours.forEach((c, i) => head.writeUInt16BE((end += c.length), 10 + i * 2));
  const steps = (values) => {
    const b = Buffer.alloc(values.length * 2);
    values.forEach((v, i) => b.writeInt16BE(v - (i ? values[i - 1] : 0), i * 2));
    return b;
  };
  const body = Buffer.concat([head, Buffer.from(points.map((q) => (q.on ? 1 : 0))), steps(xs), steps(ys)]);
  return Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]);
}

/** The slash leaves the upper right quarter of the middle whole. Mirrored three times it is the open middle. */
function plainZero(contours) {
  if (contours.length !== 3) throw new Error('the zero is not slashed any more: use the font package as it is');
  const [outer, ...halves] = contours;
  const top = outer.reduce((a, b) => (b.on && b.y > a.y ? b : a));
  const half = halves.find((c) => c.some((q) => q.on && q.x === Math.max(...halves.flat().map((o) => o.x))));
  const start = half.findIndex((q) => q.on && q.x === Math.max(...half.map((o) => o.x)));
  const stop = half.findIndex((q) => q.on && q.x === top.x && q.y > half[start].y);
  if (start < 0 || stop <= start) throw new Error('the zero has another shape than expected');
  const quarter = half.slice(start, stop + 1); // from the right to the top
  const [cx, cy] = [top.x, quarter[0].y];
  const turn = (fx, fy, backwards) => {
    const part = quarter.map((q) => ({ ...q, x: cx + (q.x - cx) * fx, y: cy + (q.y - cy) * fy }));
    return (backwards ? part.reverse() : part).slice(0, -1); // the next quarter begins with the last point
  };
  return [outer, [...turn(1, 1, false), ...turn(-1, 1, true), ...turn(-1, -1, false), ...turn(1, -1, true)]];
}

const sum = (b) => {
  let total = 0;
  for (let i = 0; i < b.length; i += 4) total = (total + (b.readUInt8(i) * 2 ** 24 + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0))) >>> 0;
  return total;
};

function convert(font) {
  const tables = readTables(font);
  const table = (tag) => tables.find((t) => t.tag === tag);
  const { data: glyf } = table('glyf');
  const { data: loca } = table('loca');
  const { zero, count } = findZero(table('post').data);
  const long = table('head').data.readInt16BE(50) === 1;
  const offset = (i) => (long ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2);
  const glyphs = Array.from({ length: count }, (_, i) => {
    const glyph = glyf.subarray(offset(i), offset(i + 1));
    return i === zero ? writeContours(plainZero(readContours(glyph))) : glyph;
  });
  table('glyf').data = Buffer.concat(glyphs);
  let at = 0;
  for (let i = 0; i <= glyphs.length; i++) {
    if (long) loca.writeUInt32BE(at, i * 4); else loca.writeUInt16BE(at / 2, i * 2);
    at += glyphs[i]?.length ?? 0;
  }
  table('head').data.writeUInt32BE(0, 8);

  const directory = Buffer.from(font.subarray(0, 12 + tables.length * 16));
  let start = directory.length;
  const parts = [directory];
  tables.forEach(({ data }, i) => {
    directory.writeUInt32BE(sum(data), 12 + i * 16 + 4);
    directory.writeUInt32BE(start, 12 + i * 16 + 8);
    directory.writeUInt32BE(data.length, 12 + i * 16 + 12);
    const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
    parts.push(padded);
    start += padded.length;
  });
  const all = Buffer.concat(parts);
  const headIndex = tables.findIndex((t) => t.tag === 'head');
  all.writeUInt32BE((0xb1b0afba - sum(all)) >>> 0, all.readUInt32BE(12 + headIndex * 16 + 8) + 8);
  return all;
}

mkdirSync(to, { recursive: true });
for (const weight of ['400Regular', '700Bold', '800ExtraBold']) {
  const font = convert(readFileSync(`${from}${weight}/AtkinsonHyperlegibleNext_${weight}.ttf`));
  writeFileSync(`${to}AtkinsonPlainZero_${weight}.ttf`, font);
  console.log(`AtkinsonPlainZero_${weight}.ttf`, font.length);
}
copyFileSync(`${from}LICENSE_FONT`, `${to}LICENSE_FONT.txt`);
