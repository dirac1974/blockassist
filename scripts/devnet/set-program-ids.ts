// DEVNET-001: rewrite (or check) every place the program IDs live.
//
// Programs are discovered from contracts/programs/<name>/src/lib.rs `declare_id!`; the current
// values are the IDs being replaced. Every occurrence of a current ID is rewritten by value, not
// by line number, in one pass (so swapping IDs between programs is safe):
//   - base58 strings in .rs/.toml/.json/.ts/.tsx/.js/.mjs/.cjs files (declare_id!, pubkey!(),
//     comments, IDL `address` fields incl. nested cross-program accounts, SDK literals)
//   - 32-byte integer arrays: Pubkey::new_from_array([...]) constants in .rs (rustfmt-style layout) and
//     IDL PDA seed constants ("program": {"kind": "const", "value": [...]}) in .json/.ts (layout kept)
//   - contracts/Anchor.toml [programs.localnet] and [programs.devnet] (section added if missing)
// --check also fails if rides or jury could leave localnet before the safeguards in cluster-policy.ts
// exist, and every run prints why.
// Lock files, node_modules, target, dist, .git and scripts/devnet itself are skipped.
//
// Usage (from scripts/devnet):
//   npx tsx set-program-ids.ts --escrow <PK> --marketplace <PK> --collateral <PK> --dispute <PK> \
//     --registry <PK> --rides <PK> --jury <PK>
//   npx tsx set-program-ids.ts --ids program-ids.devnet.json
//   npx tsx set-program-ids.ts --check [--ids program-ids.devnet.json]
// Options: --root <repo> (default ../..), --dry-run (report, write nothing),
//          --no-write-ids (do not write program-ids.devnet.json).
// Exit codes: 0 ok, 1 check failed, 2 bad arguments.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCALNET_ONLY, RIDE_SAFEGUARDS, RIDE_WARNING, type Safeguards } from './cluster-policy.js';

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_TOKEN = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;
const BYTE_ARRAY = /\[(\s*\d{1,3}\s*,){31}\s*\d{1,3}\s*,?\s*\]/g;
const TEXT_EXT = new Set(['.rs', '.toml', '.json', '.ts', '.tsx', '.js', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'target', 'dist', 'build', '.anchor', 'test-ledger', '.next']);
const SKIP_FILES = new Set(['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'Cargo.lock', 'bun.lockb']);
const SELF_DIR = join('scripts', 'devnet');
export const IDS_FILE = 'program-ids.devnet.json';

// Program IDs that legitimately appear in IDLs next to ours (nested account `address` fields).
export const WELL_KNOWN = new Set([
  '11111111111111111111111111111111',
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL',
  'BPFLoaderUpgradeab1e11111111111111111111111',
  'SysvarRent111111111111111111111111111111111',
  'SysvarC1ock11111111111111111111111111111111',
  'Sysvar1nstructions1111111111111111111111111',
  'ComputeBudget111111111111111111111111111111',
  'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr',
]);

export type Ids = Record<string, string>;

export function b58encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  return '1'.repeat(zeros) + out;
}

export function b58decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error(`invalid base58 character '${c}'`);
    n = n * 58n + BigInt(v);
  }
  const body: number[] = [];
  while (n > 0n) {
    body.unshift(Number(n % 256n));
    n /= 256n;
  }
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...body]);
}

export function isPubkey(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    return b58decode(s).length === 32;
  } catch {
    return false;
  }
}

export function discoverPrograms(root: string): Ids {
  const dir = join(root, 'contracts', 'programs');
  if (!existsSync(dir)) throw new Error(`no contracts/programs under ${root}`);
  const out: Ids = {};
  for (const name of readdirSync(dir).sort()) {
    const lib = join(dir, name, 'src', 'lib.rs');
    if (!existsSync(lib)) continue;
    const m = /^\s*declare_id!\(\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"\s*\)/m.exec(readFileSync(lib, 'utf8'));
    if (m) out[name] = m[1];
  }
  if (Object.keys(out).length === 0) throw new Error('no declare_id! found in contracts/programs/*/src/lib.rs');
  return out;
}

export function listFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(entry)) continue;
        if (relative(root, full) === SELF_DIR) continue;
        walk(full);
      } else if (st.isFile()) {
        const dot = entry.lastIndexOf('.');
        if (dot < 0 || !TEXT_EXT.has(entry.slice(dot)) || SKIP_FILES.has(entry)) continue;
        out.push(full);
      }
    }
  };
  walk(root);
  return out.sort();
}

function formatByteArray(original: string, bytes: Uint8Array): string {
  const nums = Array.from(bytes, String);
  if (!original.includes('\n')) return `[${nums.join(', ')}]`;
  const indentMatch = /\n([ \t]*)\d/.exec(original);
  const closeMatch = /\n([ \t]*)\]$/.exec(original);
  const indent = indentMatch ? indentMatch[1] : '    ';
  const lines: string[] = [];
  let line = '';
  for (const n of nums) {
    const piece = `${n},`;
    if (line && indent.length + line.length + 1 + piece.length > 100) {
      lines.push(line);
      line = piece;
    } else line = line ? `${line} ${piece}` : piece;
  }
  if (line) lines.push(line);
  return `[\n${lines.map((l) => indent + l).join('\n')}\n${closeMatch ? closeMatch[1] : ''}]`;
}

export interface FileChange {
  file: string;
  base58: number;
  byteArrays: number;
}

export function rewriteText(text: string, isRust: boolean, map: Map<string, string>): { text: string; base58: number; byteArrays: number } {
  let base58 = 0;
  let byteArrays = 0;
  let out = text.replace(B58_TOKEN, (tok) => {
    const next = map.get(tok);
    if (next === undefined || next === tok) return tok;
    base58++;
    return next;
  });
  out = out.replace(BYTE_ARRAY, (arr) => {
    const nums = arr.match(/\d+/g)!.map(Number);
    if (nums.some((n) => n > 255)) return arr;
    const key = b58encode(Uint8Array.from(nums));
    const next = map.get(key);
    if (next === undefined || next === key) return arr;
    byteArrays++;
    const bytes = b58decode(next);
    if (isRust) return formatByteArray(arr, bytes);
    // IDL seed constants (`"program": {"kind": "const", "value": [..]}`): keep the layout, swap the numbers.
    let i = 0;
    return arr.replace(/\d+/g, () => String(bytes[i++]));
  });
  return { text: out, base58, byteArrays };
}

function tomlSection(text: string, header: string): { start: number; end: number } | null {
  const re = new RegExp(`^\\[${header.replace(/\./g, '\\.')}\\][ \\t]*$`, 'm');
  const m = re.exec(text);
  if (!m) return null;
  const after = m.index + m[0].length;
  const next = /^\[/m.exec(text.slice(after));
  return { start: m.index, end: next ? after + next.index : text.length };
}

export function readTomlPrograms(text: string, cluster: string): Ids | null {
  const sec = tomlSection(text, `programs.${cluster}`);
  if (!sec) return null;
  const out: Ids = {};
  for (const m of text.slice(sec.start, sec.end).matchAll(/^\s*([A-Za-z0-9_-]+)\s*=\s*"([^"]*)"/gm)) out[m[1]] = m[2];
  return out;
}

export function setTomlPrograms(text: string, cluster: string, ids: Ids): string {
  const body = Object.entries(ids)
    .map(([k, v]) => `${k} = "${v}"`)
    .join('\n');
  const block = `[programs.${cluster}]\n${body}\n\n`;
  const sec = tomlSection(text, `programs.${cluster}`);
  if (sec) return text.slice(0, sec.start) + block + text.slice(sec.end).replace(/^\n+/, '');
  const local = tomlSection(text, 'programs.localnet');
  if (local) return text.slice(0, local.end) + block + text.slice(local.end);
  return `${text.replace(/\n*$/, '\n\n')}${block}`.replace(/\n+$/, '\n');
}

export function validateIds(ids: Ids, programs: string[]): string[] {
  const errors: string[] = [];
  for (const p of programs) {
    const v = ids[p];
    if (v === undefined) errors.push(`missing ID for program '${p}'`);
    else if (!isPubkey(v)) errors.push(`${p}: not a base58 32-byte public key: ${v}`);
  }
  for (const k of Object.keys(ids)) if (!programs.includes(k)) errors.push(`unknown program '${k}' (programs: ${programs.join(', ')})`);
  for (const [p, v] of Object.entries(ids)) if (WELL_KNOWN.has(v)) errors.push(`${p}: ${v} is a well-known program`);
  const values = Object.values(ids);
  if (new Set(values).size !== values.length) errors.push('program IDs must be distinct');
  return errors;
}

export interface RewriteResult {
  old: Ids;
  next: Ids;
  changes: FileChange[];
  anchorToml: boolean;
}

export function rewrite(root: string, next: Ids, opts: { dryRun?: boolean } = {}): RewriteResult {
  const old = discoverPrograms(root);
  const errors = validateIds(next, Object.keys(old));
  if (errors.length) throw new UsageError(errors.join('\n'));
  const map = new Map<string, string>();
  for (const [p, id] of Object.entries(old)) map.set(id, next[p]);
  const changes: FileChange[] = [];
  for (const file of listFiles(root)) {
    const text = readFileSync(file, 'utf8');
    const r = rewriteText(text, file.endsWith('.rs'), map);
    if (r.base58 + r.byteArrays === 0) continue;
    changes.push({ file: relative(root, file).split(sep).join('/'), base58: r.base58, byteArrays: r.byteArrays });
    if (!opts.dryRun) writeFileSync(file, r.text);
  }
  const tomlPath = join(root, 'contracts', 'Anchor.toml');
  let anchorToml = false;
  if (existsSync(tomlPath)) {
    const before = readFileSync(tomlPath, 'utf8');
    const ordered: Ids = {};
    const existing = readTomlPrograms(before, 'localnet') ?? {};
    for (const p of [...Object.keys(existing).filter((k) => k in next), ...Object.keys(next).filter((k) => !(k in existing))]) ordered[p] = next[p];
    let after = setTomlPrograms(before, 'localnet', ordered);
    after = setTomlPrograms(after, 'devnet', ordered);
    if (after !== before) {
      anchorToml = true;
      if (!opts.dryRun) writeFileSync(tomlPath, after);
    }
  }
  return { old, next, changes, anchorToml };
}

export interface CheckResult {
  declared: Ids;
  errors: string[];
  checked: number;
}

const IDL_HEAD = /"address":\s*"([1-9A-HJ-NP-Za-km-z]{32,44})",\s*"metadata":\s*\{\s*"name":\s*"([A-Za-z0-9_]+)"/g;
const NESTED_ADDRESS = /"address":\s*"([1-9A-HJ-NP-Za-km-z]{32,44})"/g;
const SEED_PROGRAM = /"program":\s*\{\s*"kind":\s*"const",\s*"value":\s*(\[[\d,\s]*\])/g;
const RUST_CONST = /\b(?:const|static)\s+([A-Z0-9_]+)_PROGRAM_ID\s*:[^=;]*=\s*([^;]+);/g;

// The ID a Rust constant holds, or undefined if it is written in a way this does not know. Those
// fail the check: a value nobody compares could be anything, also under a cfg attribute.
function rustId(expr: string): string | undefined {
  const text = /^(?:[a-z_]+::)*pubkey!\(\s*"([^"]+)"\s*\)$|^Pubkey::from_str_const\(\s*"([^"]+)"\s*\)$/.exec(expr);
  if (text) return text[1] ?? text[2];
  const bytes = /^Pubkey::new_from_array\(\s*\[([\d,\s]+)\]\s*\)$/.exec(expr)?.[1].match(/\d+/g)?.map(Number);
  return bytes?.length === 32 && bytes.every((n) => n <= 255) ? b58encode(Uint8Array.from(bytes)) : undefined;
}

// The limit of this is stated at RIDE_SAFEGUARDS.
function hasSuite(root: string, name: string, file: string | null): boolean {
  if (file === null || !/^contracts\/tests\/[\w-]+\.spec\.ts$/.test(file) || !existsSync(join(root, file))) return false;
  return readFileSync(join(root, file), 'utf8').split(/\r?\n/).some((line) => line.trimStart().startsWith(`describe('${name}',`));
}

// Why rides and jury may not leave localnet yet, if the policy would let them.
export function localnetErrors(root: string, localnetOnly = LOCALNET_ONLY, safeguards: Safeguards = RIDE_SAFEGUARDS): string[] {
  const missing = Object.entries(safeguards).filter(([name, file]) => !hasSuite(root, name, file));
  if (missing.length === 0) return [];
  return ['rides', 'jury']
    .filter((p) => !localnetOnly.includes(p))
    .map((p) => `${p} must stay in LOCALNET_ONLY (cluster-policy.ts) until these exist: ${missing.map(([name]) => name).join(', ')}`);
}

export function check(root: string, expected?: Ids): CheckResult {
  const declared = discoverPrograms(root);
  const programs = Object.keys(declared);
  const known = new Set(Object.values(declared));
  const errors: string[] = [];
  let checked = programs.length;
  if (new Set(Object.values(declared)).size !== programs.length) errors.push('declare_id! values are not distinct');
  errors.push(...localnetErrors(root));
  if (expected) {
    for (const e of validateIds(expected, programs)) errors.push(`expected IDs: ${e}`);
    for (const p of programs)
      if (expected[p] !== undefined && expected[p] !== declared[p])
        errors.push(`contracts/programs/${p}/src/lib.rs: declare_id! is ${declared[p]}, expected ${expected[p]}`);
  }
  const tomlPath = join(root, 'contracts', 'Anchor.toml');
  const toml = existsSync(tomlPath) ? readFileSync(tomlPath, 'utf8') : '';
  for (const cluster of ['localnet', 'devnet']) {
    const t = readTomlPrograms(toml, cluster);
    if (!t) {
      errors.push(`contracts/Anchor.toml: no [programs.${cluster}] section`);
      continue;
    }
    for (const p of programs) {
      checked++;
      if (t[p] !== declared[p]) errors.push(`contracts/Anchor.toml [programs.${cluster}] ${p} = ${t[p] ?? '(missing)'}, declare_id! is ${declared[p]}`);
    }
  }
  const idlSeen = new Map<string, number>();
  for (const file of listFiles(root)) {
    const rel = relative(root, file).split(sep).join('/');
    const text = readFileSync(file, 'utf8');
    if (file.endsWith('.rs')) {
      for (const m of text.matchAll(RUST_CONST)) {
        checked++;
        const target = m[1].toLowerCase();
        const value = rustId(m[2].trim());
        if (value === undefined) errors.push(`${rel}: cannot read ${m[1]}_PROGRAM_ID (${m[2].trim()})`);
        else if (!(target in declared)) errors.push(`${rel}: ${m[1]}_PROGRAM_ID names no program in contracts/programs`);
        else if (value !== declared[target]) errors.push(`${rel}: ${m[1]}_PROGRAM_ID is ${value}, declare_id! of ${target} is ${declared[target]}`);
      }
      continue;
    }
    if (!file.endsWith('.json') && !file.endsWith('.ts')) continue;
    let isIdl = false;
    for (const m of text.matchAll(IDL_HEAD)) {
      if (!(m[2] in declared)) continue;
      isIdl = true;
      checked++;
      idlSeen.set(m[2], (idlSeen.get(m[2]) ?? 0) + 1);
      if (m[1] !== declared[m[2]]) errors.push(`${rel}: IDL address of ${m[2]} is ${m[1]}, declare_id! is ${declared[m[2]]}`);
    }
    if (!isIdl) continue;
    for (const m of text.matchAll(NESTED_ADDRESS)) {
      if (known.has(m[1]) || WELL_KNOWN.has(m[1])) continue;
      errors.push(`${rel}: address ${m[1]} is neither a declared program nor well-known (stale ID? if legitimate, add it to WELL_KNOWN)`);
    }
    for (const m of text.matchAll(SEED_PROGRAM)) {
      checked++;
      const nums = m[1].match(/\d+/g)?.map(Number) ?? [];
      const id = nums.length === 32 && nums.every((n) => n <= 255) ? b58encode(Uint8Array.from(nums)) : `[${nums.length} numbers]`;
      if (known.has(id) || WELL_KNOWN.has(id)) continue;
      errors.push(`${rel}: PDA seed program ${id} is neither a declared program nor well-known (stale ID? if legitimate, add it to WELL_KNOWN)`);
    }
  }
  for (const p of programs) if (!idlSeen.has(p)) errors.push(`no IDL (contracts/idl/${p}.json or SDK copy) declares program ${p}`);
  return { declared, errors, checked };
}

export class UsageError extends Error {}

interface Args {
  root: string;
  ids: Ids;
  idsFile?: string;
  check: boolean;
  dryRun: boolean;
  writeIds: boolean;
}

export function parseArgs(argv: string[], here: string): Args {
  const args: Args = { root: resolve(here, '..', '..'), ids: {}, check: false, dryRun: false, writeIds: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = (): string => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
      return v;
    };
    if (a === '--check') args.check = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--no-write-ids') args.writeIds = false;
    else if (a === '--root') args.root = resolve(value());
    else if (a === '--ids') args.idsFile = resolve(value());
    else if (/^--[a-z0-9_-]+$/.test(a)) args.ids[a.slice(2)] = value();
    else throw new UsageError(`unknown argument ${a}`);
  }
  if (args.idsFile) {
    if (!existsSync(args.idsFile)) throw new UsageError(`${args.idsFile} not found`);
    const parsed = JSON.parse(readFileSync(args.idsFile, 'utf8')) as Record<string, unknown>;
    for (const [k, v] of Object.entries(parsed)) {
      if (k.startsWith('$') || k.startsWith('_')) continue;
      if (typeof v !== 'string') throw new UsageError(`${args.idsFile}: ${k} must be a string`);
      if (!(k in args.ids)) args.ids[k] = v;
    }
  }
  return args;
}

const REMINDER = `Next steps (all required before the deploy workflow will pass):
  1. Regenerate IDLs and SDK types:  cd contracts && anchor build
       cp target/idl/*.json idl/ && cp target/types/*.ts ../sdk/src/idl/ && cd ../sdk && npm run sync-idl
     (this tool already rewrote the addresses, so the IDL drift check should show no diff)
  2. cd contracts && cargo check && cargo test   (ID-consistency unit tests must pass)
  3. anchor test; cd sdk && npm test
  4. npx tsx scripts/devnet/set-program-ids.ts --check --ids scripts/devnet/${IDS_FILE}`;

export function main(argv: string[], here: string): number {
  let args: Args;
  try {
    args = parseArgs(argv, here);
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    return 2;
  }
  try {
    if (args.check) {
      const expected = Object.keys(args.ids).length ? args.ids : undefined;
      const r = check(args.root, expected);
      for (const [p, id] of Object.entries(r.declared)) console.log(`  ${p.padEnd(12)} ${id}`);
      console.log(`  WARN  ${RIDE_WARNING}`);
      if (r.errors.length) {
        for (const e of r.errors) console.log(`  FAIL  ${e}`);
        console.log(`FAIL: ${r.errors.length} problem(s) across ${r.checked} locations checked`);
        return 1;
      }
      console.log(`OK: ${r.checked} locations agree${expected ? ' and match the expected IDs' : ''}`);
      return 0;
    }
    if (Object.keys(args.ids).length === 0) throw new UsageError('pass one ID per program (--<program> <PK> or --ids <file>), or --check');
    const r = rewrite(args.root, args.ids, { dryRun: args.dryRun });
    console.log(`${args.dryRun ? '[dry run] ' : ''}Program IDs (localnet and devnet share one set):`);
    for (const p of Object.keys(r.old)) console.log(`  ${p.padEnd(12)} ${r.old[p]} -> ${r.next[p]}${r.old[p] === r.next[p] ? ' (unchanged)' : ''}`);
    console.log(`  WARN  ${RIDE_WARNING}`);
    console.log('Files changed:');
    for (const c of r.changes) console.log(`  ${c.file}  (${c.base58} base58${c.byteArrays ? `, ${c.byteArrays} byte array${c.byteArrays > 1 ? 's' : ''}` : ''})`);
    if (r.anchorToml) console.log('  contracts/Anchor.toml  ([programs.localnet] and [programs.devnet])');
    if (r.changes.length === 0 && !r.anchorToml) console.log('  (none: already set)');
    if (args.writeIds && !args.dryRun) {
      const idsPath = join(args.root, 'scripts', 'devnet', IDS_FILE);
      const ordered: Ids = {};
      for (const p of Object.keys(r.old)) ordered[p] = r.next[p];
      mkdirSync(dirname(idsPath), { recursive: true });
      writeFileSync(idsPath, `${JSON.stringify(ordered, null, 2)}\n`);
      console.log(`Wrote ${relative(args.root, idsPath).split(sep).join('/')}`);
    }
    console.log(`\n${REMINDER}`);
    return 0;
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    return e instanceof UsageError ? 2 : 1;
  }
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) process.exit(main(process.argv.slice(2), dirname(fileURLToPath(import.meta.url))));
