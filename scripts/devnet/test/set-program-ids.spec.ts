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
  localnetErrors,
  main,
  readTomlPrograms,
  rewrite,
  type Ids,
} from '../set-program-ids.js';
import { LOCALNET_ONLY, RIDE_SAFEGUARDS } from '../cluster-policy.js';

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
const BYTE_ARRAYS = /\[(\s*\d{1,3}\s*,){31}\s*\d{1,3}\s*,?\s*\]/g;
function byteArrayKeys(text: string): string[] {
  return [...text.matchAll(BYTE_ARRAYS)].map((m) => b58encode(Uint8Array.from(m[0].match(/\d+/g)!.map(Number))));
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

  it('the committed tree agrees with itself (the devnet section appears with the real IDs)', () => {
    expect(check(root).errors.filter((e) => e !== 'contracts/Anchor.toml: no [programs.devnet] section')).toEqual([]);
  });

  it('rewrites every location and then passes --check with the new IDs', () => {
    const old = discoverPrograms(root);
    expect(Object.keys(old).sort()).toEqual(['collateral', 'dispute', 'escrow', 'jury', 'marketplace', 'registry', 'rides']);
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
    const arrays = byteArrayKeys(all);
    for (const id of Object.values(old)) expect(arrays).not.toContain(id);
    expect(arrays).toContain(next.dispute);
    expect(arrays).toContain(next.escrow);
    expect(check(root, next).errors).toEqual([]);

    // The rides constant, and the resolver's seeds in the rides IDL and its SDK copies.
    expect(arrays.filter((id) => id === next.jury).length).toBeGreaterThanOrEqual(4);

    // IDL PDA seed `"program": {"kind": "const", "value": [..]}` (seeds::program = DISPUTE_PROGRAM_ID)
    const escrowIdl = readFileSync(join(root, 'contracts', 'idl', 'escrow.json'), 'utf8');
    const seeds = [...escrowIdl.matchAll(/"program":\s*\{\s*"kind":\s*"const",\s*"value":\s*(\[[\d,\s]*\])/g)].map((m) => m[1]);
    const disputeSeed = seeds.find((v) => b58encode(Uint8Array.from(JSON.parse(v) as number[])) === next.dispute);
    expect(disputeSeed?.split('\n').length).toBe(34);
    expect(r.changes.find((c) => c.file === 'contracts/idl/escrow.json')?.byteArrays).toBeGreaterThan(0);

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
    const { registry: _registry, ...rest } = ids;
    expect(() => rewrite(root, rest)).toThrow(/missing ID for program 'registry'/);
    expect(() => rewrite(root, { ...ids, oracle: randomKey() })).toThrow(/unknown program 'oracle'/);
    expect(() => rewrite(root, { ...ids, jury: '1'.repeat(32) })).toThrow(/jury: 1+ is a well-known program/);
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
    expect(errors).toContain(`marketplace/src/lib.rs: ESCROW_PROGRAM_ID is ${old.escrow}`);
    expect(errors).toContain(`sdk/src/idl/raw.ts: address ${old.marketplace} is neither a declared program`);
    expect(errors).toMatch(/\[programs\.localnet\] registry/);
  });

  it('--check catches a stale PDA seed program in an IDL', () => {
    const old = discoverPrograms(root);
    const next = freshIds(Object.keys(old));
    rewrite(root, next);
    const idl = join(root, 'contracts', 'idl', 'collateral.json');
    const json = JSON.parse(readFileSync(idl, 'utf8')) as unknown;
    const stale = Array.from(b58decode(old.dispute));
    const swap = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(swap);
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (o.kind === 'const' && Array.isArray(o.value) && b58encode(Uint8Array.from(o.value as number[])) === next.dispute) return { ...o, value: stale };
        return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, swap(x)]));
      }
      return v;
    };
    writeFileSync(idl, JSON.stringify(swap(json), null, 2));
    expect(check(root, next).errors.join('\n')).toContain(`collateral.json: PDA seed program ${old.dispute} is neither`);
  });

  describe('the jury that rides trusts', () => {
    const ridesLib = (): string => join(root, 'contracts', 'programs', 'rides', 'src', 'lib.rs');
    const errors = (): string[] => check(root).errors.filter((e) => !e.includes('no [programs.devnet] section'));
    const declared = (): string => discoverPrograms(root).jury;
    const JURY_CONST = /JURY_PROGRAM_ID: Pubkey = Pubkey::new_from_array\(\[[^\]]+\]\);/;

    it('fails when the constant is not the ID of the jury program', () => {
      const other = randomKey();
      const text = readFileSync(ridesLib(), 'utf8');
      expect(text).toMatch(JURY_CONST);
      writeFileSync(ridesLib(), text.replace(JURY_CONST, `JURY_PROGRAM_ID: Pubkey = pubkey!("${other}");`));
      expect(errors()).toEqual([`contracts/programs/rides/src/lib.rs: JURY_PROGRAM_ID is ${other}, declare_id! of jury is ${declared()}`]);
    });

    it('fails when a build flag swaps in another jury, in any file and in any notation', () => {
      const other = randomKey();
      const text = readFileSync(ridesLib(), 'utf8');
      const constant = (value: string): string => `#[cfg(feature = "test-jury")]\npub const JURY_PROGRAM_ID: Pubkey = ${value};\n`;
      writeFileSync(ridesLib(), text + constant(`anchor_lang::solana_program::pubkey!("${other}")`));
      expect(errors()).toEqual([`contracts/programs/rides/src/lib.rs: JURY_PROGRAM_ID is ${other}, declare_id! of jury is ${declared()}`]);
      writeFileSync(ridesLib(), text);
      writeFileSync(join(root, 'contracts', 'programs', 'rides', 'src', 'jury.rs'), constant('test_jury::ID'));
      expect(errors()).toEqual(['contracts/programs/rides/src/jury.rs: cannot read JURY_PROGRAM_ID (test_jury::ID)']);
    });

    it('fails on a constant that names no program, even with the ID of a real one', () => {
      writeFileSync(ridesLib(), `${readFileSync(ridesLib(), 'utf8')}\npub const ORACLE_PROGRAM_ID: Pubkey = pubkey!("${declared()}");\n`);
      expect(errors()).toEqual(['contracts/programs/rides/src/lib.rs: ORACLE_PROGRAM_ID names no program in contracts/programs']);
    });

    it('fails on an unknown PDA seed program in the rides IDL', () => {
      const other = randomBytes(32);
      const idl = join(root, 'contracts', 'idl', 'rides.json');
      const jury = Array.from(b58decode(declared()));
      const swap = (_k: string, v: unknown): unknown => (JSON.stringify(v) === JSON.stringify(jury) ? Array.from(other) : v);
      writeFileSync(idl, JSON.stringify(JSON.parse(readFileSync(idl, 'utf8')), swap, 2));
      const found = errors();
      expect(found.length).toBeGreaterThan(0);
      for (const e of found) expect(e).toContain(`contracts/idl/rides.json: PDA seed program ${b58encode(other)} is neither`);
    });
  });

  describe('rides and jury stay on localnet', () => {
    const [draw, lists, decision] = Object.keys(RIDE_SAFEGUARDS);
    const proof = 'contracts/tests/safeguards.spec.ts';
    const suites = (...lines: string[]): void => writeFileSync(join(root, proof), lines.join('\n'));
    const suite = (name: string): string => `describe('${name}', () => {`;

    it('today: both are localnet-only, and what is built does not change that: the owner has not decided', () => {
      expect(LOCALNET_ONLY).toEqual(['rides', 'jury']);
      expect(RIDE_SAFEGUARDS).toEqual({
        'a random draw of the reviewers': 'contracts/tests/draw.spec.ts',
        'two signatures and slow changes for the lists of reviewers': 'contracts/tests/lists.spec.ts',
        "the owner's decision to lift this block": null,
      });
      expect(localnetErrors(root)).toEqual([]);
      // Against the repository itself: both suites are there, the decision is not.
      const missing = ['rides', 'jury'].map((p) => `${p} must stay in LOCALNET_ONLY (cluster-policy.ts) until these exist: ${decision}`);
      expect(localnetErrors(repo, [])).toEqual(missing);
    });

    it('asks for the draw, the lists and the decision before either may leave', () => {
      const asks = (p: string, missing: string): string => `${p} must stay in LOCALNET_ONLY (cluster-policy.ts) until these exist: ${missing}`;
      const all = [draw, lists, decision].join(', ');
      expect(localnetErrors(root, [], { [draw]: null, [lists]: null, [decision]: null })).toEqual([asks('rides', all), asks('jury', all)]);
      suites(suite(draw), suite(lists));
      expect(localnetErrors(root, ['rides'], { [draw]: proof, [lists]: null })).toEqual([asks('jury', lists)]);
      expect(localnetErrors(root, [], { [draw]: proof, [lists]: proof })).toEqual([]);
    });

    it('is not satisfied by any file that happens to exist', () => {
      const missing = (file: string): number => localnetErrors(root, [], { [draw]: file, [lists]: file }).length;
      suites(suite(draw), suite(lists));
      expect(missing(proof)).toBe(0);
      for (const other of ['contracts/tests/rides.spec.ts', 'contracts/tests/no-such.spec.ts', 'contracts/tests', 'README.md', `./${proof}`]) expect(missing(other), other).toBe(2);
      for (const bad of [suite(draw).replace('describe', 'describe.skip'), `// ${suite(draw)}`, suite(`${draw} and more`)]) {
        suites(bad, suite(lists));
        expect(missing(proof), bad).toBe(2);
      }
    });

    it('prints the warning on every check', () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      main(['--check', '--root', root], here);
      expect(log.mock.calls.flat().join('\n')).toContain('WARN  whoever holds the keys of the jury operator and approver fills the lists that reviewers are drawn from, and so decides ride disputes');
    });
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
    expect(main(['--check', '--root', root, '--escrow', randomKey()], here)).toBe(1);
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
