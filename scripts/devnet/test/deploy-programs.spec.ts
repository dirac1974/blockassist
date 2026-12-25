import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOCALNET_ONLY, PUBLIC_GENESIS, isLocalnet } from '../cluster-policy.js';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const read = (...path: string[]): string => readFileSync(join(repo, ...path), 'utf8').replace(/\r\n/g, '\n');
const script = read('scripts', 'devnet', 'deploy-programs.sh');

const DEVNET_RPC = 'https://api.devnet.solana.com';
const LOCAL_RPC = 'http://127.0.0.1:8899';
const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';

// Stands in for the Solana CLI: logs every call and answers only what the script asks for.
const STUB_SOLANA = `#!/usr/bin/env bash
echo "solana $*" >> "$STUB_LOG"
case "$1 \${2:-}" in
  genesis-hash*) echo "$STUB_GENESIS" ;;
  rent*) echo "Rent-exempt minimum: 1000000" ;;
  balance*) echo "100000000000 lamports" ;;
  'program show') exit 1 ;;
  'program deploy') ;;
  *) exit 1 ;;
esac
`;
const STUB_KEYGEN = `#!/usr/bin/env bash
echo "solana-keygen $*" >> "$STUB_LOG"
if [ "$1" = pubkey ]; then echo "PUBKEY-OF-$(basename "$2" .json)"; fi
`;

// Each run starts a dozen processes, which is slow on Windows.
describe('deploy-programs.sh', { timeout: 60_000 }, () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ba-deploy-'));
    for (const d of ['bin', 'so', 'keys']) mkdirSync(join(dir, d));
    for (const [name, text] of [['solana', STUB_SOLANA], ['solana-keygen', STUB_KEYGEN]] as const) {
      writeFileSync(join(dir, 'bin', name), text);
      chmodSync(join(dir, 'bin', name), 0o755);
    }
    for (const p of ['escrow', ...LOCALNET_ONLY]) writeFileSync(join(dir, 'so', `${p}.so`), 'x'.repeat(1000));
    writeFileSync(join(dir, 'deploy.sh'), script);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function run(mode: 'plan' | 'deploy', rpc: string, programs: string[], genesis = 'LocalGenesis'): { status: number | null; out: string; summary: string; calls: string } {
    const env = { ...process.env, PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH ?? ''}`, STUB_LOG: 'calls.log', STUB_GENESIS: genesis, GITHUB_STEP_SUMMARY: 'summary.md' };
    const r = spawnSync('bash', ['deploy.sh', mode, 'so', 'keys', rpc, ...programs], { cwd: dir, env, encoding: 'utf8' });
    const text = (name: string): string => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
    return { status: r.status, out: r.stdout + r.stderr, summary: text('summary.md'), calls: text('calls.log') };
  }

  it('uses the same policy as cluster-policy.ts', () => {
    expect(/^localnet_only='([^']*)'$/m.exec(script)?.[1].split(' ')).toEqual(LOCALNET_ONLY);
    const refused = /^\s*'' \| (.+)\) return 1 ;;$/m.exec(script)?.[1].split(' | ');
    expect(refused).toEqual(PUBLIC_GENESIS);
  });

  it('plans the deployable programs on devnet with a loud jury warning', () => {
    const r = run('plan', DEVNET_RPC, ['escrow']);
    expect(r.status, r.out).toBe(0);
    for (const text of [r.out, r.summary]) expect(text).toContain('a dishonest operator decides every ride dispute');
    expect(r.out).toContain('::warning::');
  });

  const both = LOCALNET_ONLY.flatMap((p) => (['plan', 'deploy'] as const).map((mode) => [p, mode] as const));
  it.each(both)('refuses %s on devnet in %s, before reading a key or sending anything', (program, mode) => {
    const r = run(mode, DEVNET_RPC, ['escrow', program]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`::error::${program} refused`);
    expect(r.out).toContain('until there is a random draw of the reviewers and a check of who may be one');
    expect(r.calls).toBe('');
  });

  it('knows every program in the repository', () => {
    const known = /^known_programs='([^']*)'$/m.exec(script)?.[1].split(' ');
    expect(known?.sort()).toEqual(readdirSync(join(repo, 'contracts', 'programs')).sort());
  });

  // A path to the same files must not pass for another program, wherever it stands in the list.
  const disguised = ['./jury', './rides', 'jury/', '../so/jury', 'JURY', 'rides jury', '', 'oracle'];
  it.each(disguised)('refuses the name "%s" before doing anything, also on a local validator', (name) => {
    for (const [mode, rpc] of [['plan', DEVNET_RPC], ['deploy', DEVNET_RPC], ['deploy', LOCAL_RPC]] as const) {
      const r = run(mode, rpc, ['escrow', name]);
      expect(r.status, r.out).toBe(2);
      expect(r.out).toBe(`::error::unknown program '${name}' (known: escrow marketplace collateral dispute registry rides jury)\n`);
      expect(r.calls + r.summary).toBe('');
    }
  });

  it.each(LOCALNET_ONLY)('refuses %s on a loopback tunnel to devnet', (program) => {
    const r = run('deploy', LOCAL_RPC, [program], DEVNET_GENESIS);
    expect(r.status).toBe(1);
    expect(r.calls.trim()).toBe(`solana genesis-hash --url ${LOCAL_RPC}`);
  });

  it.each(['http://127.0.0.1.example.com:8899', 'http://localhost@example.com', 'https://api.mainnet-beta.solana.com'])('does not take %s for localnet', (rpc) => {
    expect(isLocalnet(rpc, 'LocalGenesis')).toBe(false);
    expect(run('deploy', rpc, ['rides']).status).toBe(1);
  });

  it.each(both)('allows %s on a local validator in %s', (program, mode) => {
    expect(isLocalnet(LOCAL_RPC, 'LocalGenesis')).toBe(true);
    // The stub knows no deployed program, so deploy stops at its closing `program show`.
    const r = run(mode, LOCAL_RPC, [program]);
    if (mode === 'plan') expect(r.status, r.out).toBe(0);
    else expect(r.calls).toContain(`solana program deploy so/${program}.so`);
    expect(r.out).not.toContain('::error::');
  });
});

describe('deploy-devnet.yml', () => {
  const workflow = read('.github', 'workflows', 'deploy-devnet.yml');
  it('never offers a localnet-only program and names the reason', () => {
    const all = /^\s*ALL_PROGRAMS: '([^']*)'$/m.exec(workflow)![1].split(' ');
    for (const p of LOCALNET_ONLY) expect(all).not.toContain(p);
    const refused = /^\s*(.+)\) echo "::error::\$p is refused on devnet until there is a random draw [^\n]*exit 1 ;;$/m.exec(workflow)?.[1].split(' | ');
    expect(refused).toEqual(LOCALNET_ONLY);
  });
});
