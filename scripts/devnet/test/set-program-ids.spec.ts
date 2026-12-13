import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  b58decode,
  b58encode,
  check,
  discoverPrograms,
  isPubkey,
  listFiles,
  main,
  readTomlPrograms,
  rewrite,
  type Ids,
} from '../set-program-ids.js';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const SKIP = new Set(['node_modules', 'target', 'dist', '.anchor', 'test-ledger']);

function copyRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'ba-ids-'));
  for (const dir of ['contracts', 'sdk']) cpSync(join(repo, dir), join(root, dir), { recursive: true, filter: (src) => !SKIP.has(basename(src)) });
  return root;
}

const randomKey = (): string => b58encode(randomBytes(32));
function freshIds(programs: string[]): Ids {
  return Object.fromEntries(programs.map((p) => [p, randomKey()]));
}
function readAll(root: string): string {
  return listFiles(root)
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
}
const quiet = () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
};

describe('base58', () => {
  it('decodes the committed escrow byte array to the escrow declare_id', () => {
    const bytes = [
      11, 16, 145, 135, 114, 232, 40, 3, 130, 185, 174, 161, 239, 13, 157, 74, 213, 62, 151, 95, 18, 211, 136, 202, 114, 248, 52, 232, 195,
      41, 239, 59,
    ];
    expect(b58encode(Uint8Array.from(bytes))).toBe('kC8zxFFhBG6ZegXFhciNVvcxoxSmdKjm1Dgpox9u1Q6');
  });
  it('round-trips random keys and leading zeros', () => {
    for (let i = 0; i < 200; i++) {
      const b = randomBytes(32);
      if (i % 50 === 0) b[0] = 0;
      expect(Array.from(b58decode(b58encode(b)))).toEqual(Array.from(b));
    }
    expect(b58encode(new Uint8Array(32))).toBe('11111111111111111111111111111111');
  });
  it('validates public keys', () => {
    expect(isPubkey('kC8zxFFhBG6ZegXFhciNVvcxoxSmdKjm1Dgpox9u1Q6')).toBe(true);
    expect(isPubkey('kC8zxFFhBG6ZegXFhciNVvcxoxSmdKjm1Dgpox9u1Q0')).toBe(false);
    expect(isPubkey('short')).toBe(false);
  });
});

describe('set-program-ids on a temp copy of the repo', () => {
  let root: string;
  beforeEach(() => {
    root = copyRepo();
    quiet();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('the committed tree agrees with itself except for the missing devnet section', () => {
    const r = check(root);
    expect(r.errors).toEqual(['contracts/Anchor.toml: no [programs.devnet] section']);
  });

  it('rewrites every location and then passes --check with the new IDs', () => {
    const old = discoverPrograms(root);
    expect(Object.keys(old).sort()).toEqual(['collateral', 'dispute', 'escrow', 'marketplace', 'registry']);
    const next = freshIds(Object.keys(old));
    const r = rewrite(root, next);
    const files = r.changes.map((c) => c.file);
    for (const p of Object.keys(old)) {
      expect(files).toContain(`contracts/programs/${p}/src/lib.rs`);
      expect(files).toContain(`contracts/idl/${p}.json`);
      expect(files).toContain(`sdk/src/idl/${p}.ts`);
    }
    expect(files).toContain('sdk/src/idl/raw.ts');
    expect(r.changes.find((c) => c.file === 'contracts/programs/escrow/src/lib.rs')?.byteArrays).toBe(1);
    expect(r.changes.find((c) => c.file === 'contracts/programs/marketplace/src/lib.rs')?.byteArrays).toBe(1);
    expect(r.changes.find((c) => c.file === 'contracts/programs/collateral/src/lib.rs')?.byteArrays).toBe(1);

    const all = readAll(root);
    for (const id of Object.values(old)) expect(all).not.toContain(id);
    expect(check(root, next).errors).toEqual([]);

    const toml = readFileSync(join(root, 'contracts', 'Anchor.toml'), 'utf8');
    expect(readTomlPrograms(toml, 'localnet')).toEqual(next);
    expect(readTomlPrograms(toml, 'devnet')).toEqual(next);
    expect(toml.indexOf('[programs.devnet]')).toBeGreaterThan(toml.indexOf('[programs.localnet]'));
    expect(toml).toContain('[registry]');

    for (const p of Object.keys(old)) {
      const idl = JSON.parse(readFileSync(join(root, 'contracts', 'idl', `${p}.json`), 'utf8')) as { address: string };
      expect(idl.address).toBe(next[p]);
    }
    const escrowRs = readFileSync(join(root, 'contracts', 'programs', 'escrow', 'src', 'lib.rs'), 'utf8');
    const arr = /DISPUTE_PROGRAM_ID: Pubkey = Pubkey::new_from_array\((\[[^\]]+\])\)/.exec(escrowRs)![1];
    expect(b58encode(Uint8Array.from(arr.match(/\d+/g)!.map(Number)))).toBe(next.dispute);
    for (const line of arr.split('\n')) expect(line.length).toBeLessThanOrEqual(100);
    expect(escrowRs).toContain(`declare_id!("${next.escrow}")`);
  });

  it('is idempotent', () => {
    const next = freshIds(Object.keys(discoverPrograms(root)));
    rewrite(root, next);
    const before = readAll(root);
    const again = rewrite(root, next);
    expect(again.changes).toEqual([]);
    expect(again.anchorToml).toBe(false);
    expect(readAll(root)).toBe(before);
  });

  it('handles swapped IDs in one pass', () => {
    const old = discoverPrograms(root);
    const swapped = { ...old, escrow: old.dispute, dispute: old.escrow };
    rewrite(root, swapped);
    expect(check(root, swapped).errors).toEqual([]);
  });

  it('dry run writes nothing', () => {
    const before = readAll(root);
    const r = rewrite(root, freshIds(Object.keys(discoverPrograms(root))), { dryRun: true });
    expect(r.changes.length).toBeGreaterThan(0);
    expect(readAll(root)).toBe(before);
  });

  it('rejects bad input without touching files', () => {
    const before = readAll(root);
    const programs = Object.keys(discoverPrograms(root));
    const ids = freshIds(programs);
    expect(() => rewrite(root, { ...ids, escrow: 'not-a-key' })).toThrow(/escrow: not a base58/);
    expect(() => rewrite(root, { ...ids, escrow: ids.dispute })).toThrow(/distinct/);
    const { registry: _registry, ...four } = ids;
    expect(() => rewrite(root, four)).toThrow(/missing ID for program 'registry'/);
    expect(() => rewrite(root, { ...ids, oracle: randomKey() })).toThrow(/unknown program 'oracle'/);
    expect(readAll(root)).toBe(before);
  });

  it('--check catches a stale cross-program constant, IDL address and Anchor.toml entry', () => {
    const old = discoverPrograms(root);
    const next = freshIds(Object.keys(old));
    rewrite(root, next);
    const mp = join(root, 'contracts', 'programs', 'marketplace', 'src', 'lib.rs');
    const bytes = Array.from(b58decode(old.escrow)).join(', ');
    writeFileSync(mp, readFileSync(mp, 'utf8').replace(/ESCROW_PROGRAM_ID: Pubkey = Pubkey::new_from_array\(\[[^\]]+\]\)/, `ESCROW_PROGRAM_ID: Pubkey = Pubkey::new_from_array([${bytes}])`));
    const raw = join(root, 'sdk', 'src', 'idl', 'raw.ts');
    writeFileSync(raw, readFileSync(raw, 'utf8').replace(next.marketplace, old.marketplace));
    const toml = join(root, 'contracts', 'Anchor.toml');
    writeFileSync(toml, readFileSync(toml, 'utf8').replace(`registry = "${next.registry}"`, `registry = "${old.registry}"`));
    const errors = check(root, next).errors.join('\n');
    expect(errors).toMatch(/marketplace\/src\/lib\.rs: ESCROW_PROGRAM_ID is kC8zx/);
    expect(errors).toMatch(/sdk\/src\/idl\/raw\.ts: address kCGg\w+ is neither a declared program/);
    expect(errors).toMatch(/\[programs\.localnet\] registry/);
  });

  it('--check fails when the declared IDs differ from the expected file', () => {
    const next = freshIds(Object.keys(discoverPrograms(root)));
    rewrite(root, next);
    const errors = check(root, { ...next, registry: randomKey() }).errors;
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/registry\/src\/lib\.rs: declare_id! is/);
  });

  it('CLI: writes program-ids.devnet.json, then --check --ids passes (exit codes 0/1/2)', () => {
    const next = freshIds(Object.keys(discoverPrograms(root)));
    const args = Object.entries(next).flatMap(([k, v]) => [`--${k}`, v]);
    expect(main(['--check', '--root', root], here)).toBe(1);
    expect(main(['--root', root, '--escrow', 'nope'], here)).toBe(2);
    expect(main(['--root', root, '--bogus'], here)).toBe(2);
    expect(main(['--root', root, ...args], here)).toBe(0);
    const idsFile = join(root, 'scripts', 'devnet', 'program-ids.devnet.json');
    expect(existsSync(idsFile)).toBe(true);
    expect(JSON.parse(readFileSync(idsFile, 'utf8'))).toEqual(next);
    expect(main(['--check', '--root', root, '--ids', idsFile], here)).toBe(0);
    expect(main(['--root', root, '--ids', idsFile], here)).toBe(0);
  });
});
