// Rebuilds vegas.json from OpenStreetMap (© OpenStreetMap contributors, ODbL). Run by hand, not in CI:
//   1. Send the query below to an Overpass server once and save the answer as roads.json.
//   2. node src/map/data/build-roads.mjs roads.json src/map/data/vegas.json
//
// [out:json][timeout:90];
// (way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"](35.94,-115.40,36.34,-114.92);
//  way["leisure"~"^(park|golf_course)$"]["name"](35.94,-115.40,36.34,-114.92);
//  way["aeroway"~"^(aerodrome|runway)$"](35.94,-115.40,36.34,-114.92);
//  way["natural"="water"]["name"](35.94,-115.40,36.34,-114.92););
// out tags geom;
import { readFileSync, writeFileSync } from 'node:fs';

const files = process.argv.slice(2);
const to = files.pop();
const elements = files.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).elements).filter((e) => e.tags.highway !== 'motorway_link');
const KX = 111320 * Math.cos((36.14 * Math.PI) / 180);
const KY = 110950;
const toXY = (g) => [g.lon * KX, g.lat * KY];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function segmentDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = segmentDistance(points[i], points[0], points[points.length - 1]);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(points.slice(at), tolerance)];
}
const length = (line) => line.slice(1).reduce((sum, p, i) => sum + dist(p, line[i]), 0);

// Joins ways that share an end point into longer lines.
function join(lines, gap = 1) {
  const rest = lines.map((l) => [...l]);
  const out = [];
  while (rest.length) {
    let line = rest.pop();
    for (let grew = true; grew; ) {
      grew = false;
      for (let i = 0; i < rest.length; i++) {
        const other = rest[i];
        const [s, e, os, oe] = [line[0], line.at(-1), other[0], other.at(-1)];
        if (dist(e, os) < gap) line = [...line, ...other.slice(1)];
        else if (dist(s, oe) < gap) line = [...other, ...line.slice(1)];
        else if (dist(e, oe) < gap) line = [...line, ...[...other].reverse().slice(1)];
        else if (dist(s, os) < gap) line = [...[...other].reverse(), ...line.slice(1)];
        else continue;
        rest.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(line);
  }
  return out;
}

// A divided road is two parallel ways. One line is enough at the scale of this map.
function dropParallel(lines, gap) {
  const kept = [];
  const near = (p) => kept.some((k) => k.some((q, i) => i > 0 && segmentDistance(p, k[i - 1], q) < gap));
  for (const line of [...lines].sort((a, b) => length(b) - length(a))) {
    const dense = [];
    line.forEach((p, i) => {
      if (i) {
        const a = line[i - 1];
        const steps = Math.ceil(dist(a, p) / 60);
        for (let s = 1; s < steps; s++) dense.push([a[0] + ((p[0] - a[0]) * s) / steps, a[1] + ((p[1] - a[1]) * s) / steps]);
      }
      dense.push(p);
    });
    let run = [];
    const flush = (closing) => { if (run.length > 1 && length(run) > 150) kept.push(closing ? [...run, closing] : run); run = []; };
    const added = kept.length;
    const flags = dense.map(near);
    dense.forEach((p, i) => {
      if (!flags[i]) { if (!run.length && i && flags[i - 1]) run.push(dense[i - 1]); run.push(p); } else flush(p);
    });
    flush();
    for (let i = added; i < kept.length; i++) kept[i] = simplify(kept[i], 4);
  }
  return kept;
}

function encode(line) {
  let out = '';
  let px = 0;
  let py = 0;
  const put = (v) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 0x20) { out += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>= 5; }
    out += String.fromCharCode(n + 63);
  };
  for (const p of line) {
    const y = Math.round((p[1] / KY) * 1e5);
    const x = Math.round((p[0] / KX) * 1e5);
    put(y - py);
    put(x - px);
    py = y;
    px = x;
  }
  return out;
}

const SHORT = { Road: 'Rd', Avenue: 'Ave', Boulevard: 'Blvd', Street: 'St', Drive: 'Dr', Parkway: 'Pkwy', Lane: 'Ln', Highway: 'Hwy', Freeway: 'Fwy', Expressway: 'Expy' };
const shortName = (name) => name.replace(/^(North|South|East|West) (?=\S+ \S)/, '').replace(/ (Road|Avenue|Boulevard|Street|Drive|Parkway|Lane|Highway|Freeway|Expressway)$/, (_, w) => ` ${SHORT[w]}`);
const routeName = (ref = '') => ref.split(';').map((r) => r.replace(/^I[ -]?/, 'I-').replace(/^CR /, '')).filter((r) => /^(I-\d|US \d|\d{3}$)/.test(r))[0] ?? '';

const groups = new Map();
const areas = { park: [], water: [], airport: [], runway: [] };
for (const e of elements) {
  const t = e.tags;
  const line = e.geometry.map(toXY);
  if (!t.highway) {
    const kind = t.natural === 'water' ? 'water' : t.aeroway === 'runway' ? 'runway' : t.aeroway ? 'airport' : 'park';
    const w = Math.max(...line.map((p) => p[0])) - Math.min(...line.map((p) => p[0]));
    const h = Math.max(...line.map((p) => p[1])) - Math.min(...line.map((p) => p[1]));
    if (kind === 'runway' ? length(line) > 600 : w * h > 160000) areas[kind].push(encode(simplify(line, 15)));
    continue;
  }
  const cls = t.highway === 'motorway' || t.highway === 'trunk' ? 'a' : t.highway === 'primary' ? 'b' : t.highway === 'secondary' ? 'c' : 'd';
  const name = cls === 'a' ? routeName(t.ref) || shortName(t.name ?? '') : shortName(t.name ?? '');
  if (!name) continue;
  const key = `${cls}|${name}`;
  groups.set(key, [...(groups.get(key) ?? []), line]);
}
const roads = [];
for (const [key, lines] of groups) {
  const [cls, name] = key.split('|');
  const kept = dropParallel(join(lines).map((l) => simplify(l, 4)), cls === 'a' ? 90 : 45);
  // Cutting where the two carriageways met leaves small gaps: close them again.
  const joined = join(kept, 140).map((l) => simplify(l, cls === 'a' ? 9 : 7)).filter((l) => length(l) > 250);
  if (joined.reduce((s, l) => s + length(l), 0) < (cls === 'd' ? 600 : 900)) continue;
  roads.push([cls, name, joined.map(encode)]);
}
roads.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1].localeCompare(b[1])));
writeFileSync(to, JSON.stringify({ source: '© OpenStreetMap contributors, ODbL', roads, ...areas }));
console.log(roads.length, 'roads', JSON.stringify(roads).length, 'bytes', Object.entries(areas).map(([k, v]) => `${k} ${v.length}`).join(', '));
