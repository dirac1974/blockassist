import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';

const ids = sdk.IDL_PROGRAM_IDS;
const customer = new PublicKey(new Uint8Array(32).fill(1));
const assistant = new PublicKey(new Uint8Array(32).fill(2));
const mint = new PublicKey(new Uint8Array(32).fill(3));
const orderId = new Uint8Array(32).fill(7);
const listingId = new Uint8Array(32).fill(9);

// Computed independently with Rust (anchor-lang 0.30.1 Pubkey::find_program_address, ATA as
// find_program_address([owner, token_program, mint], associated_token_program)) for the inputs above.
const RUST = {
  escrowConfig: 'DUSJ76LEB6JCzB1CwUCooycbcnqtHAkpbDYbwjRbYPMT',
  marketplaceConfig: '7FvbeSmpzvErTPZqCUvdphaH7aCAUt9P77Z3A76H3uzr',
  collateralConfig: 'EfoP96hmkg8mc24g3yoYDdbeijHXyLPhSVZToggcWD5a',
  disputeConfig: '4SxsJeDEPRRkEqcieDcxPcLrcoVaF3uHBaMYoK9UZVzR',
  escrow: '5bcfJSuyWaSy6xmDEVNVrgdTiKPP5SLfGt7gfXnTRyDj',
  escrowVault: '7F3jnCPLKRKqkN5WfF6RQKV4rYAV6rwr951zfHvxPeAt',
  listing: 'FBTiba83Cgwc63EFqk5pZ2dqVcU1Fdu6s9XLYoomc5cT',
  listingFeeVault: '26XvGM6Lh3YJ1x6RXaoPmZLEhJjwLFZwbgDMrCzixr9M',
  case: 'GvfoEHRdQw6qnvRg8v48JuMaKu6BmZNDCfdoR7WbhLMt',
  bondVault: '8U4LMLrmVky67m9SYTf9yTZsQCcwc3EHaGq34A4bUhhT',
  resolver: 'C8J9YsLheU5ut3tmmEXyG5Z6CQmQYFeEqfRTkkrqvud9',
  collateral: 'EdexsiQLwvJS8jryk4b2SHgbpF2h81cjMSkJaNfeoniK',
  collateralVault: '2hXKkdo26HcYG2CncxdQZCBwac9tMk5cCDxQBenqJjrx',
  lock: 'Hp8kfAjEJusKxrtSaiUXu5XcttCkR6E9jByLuLRp5KJz',
  profile: 'HdsuTHpwvdTywGeCHr4s2yL7t48QVVTb2evcV7wykRHd',
  ridesConfig: 'HhP6oUCGR57o9Bt3pmN7ZNhLmKxB8Wgg57M5ocWr5WMz',
  ride: 'EAkESzEwgKMF5YvANgcvDHemcdxi1gVNd7D1cqWphFFj',
  rideVault: '3V3JyxfRkcK3CkQnwQGeanEu6b5bDdTSnFghsNYk8qeG',
  juryConfig: '2qndkWyG86YattDfdhQX8TaAyuferKuWPZ4UMcWubriH',
  panel: 'CyWegpAMA9sAeLYpec7ccdgryBrb2qEBAR2vTJLp28bF',
  redraw: 'CBHoFfApYqVzmsq5uGNSL96qwWvCWqXyTG1pC3zG4cQk',
  pool: 'FD4XXoNxdyghMkhcw2Wq6mUGTQrhdwMRtgqeQEPWpYPU',
  claims: 'FTxN3WQ2TAs5KpHcpcM8njeHBFMGzc9Rw2tKJsbgqVHX',
  juryResolver: '5rcj2XrUcsF43zxdgDAVnRYCX78QA3tsFAdd9aP5G6rQ',
  escrowProgramData: 'FcSvQF4a863JCekVtd71QmnpL8uBPGe342L6vBRp8g2m',
};

describe('PDA helpers', () => {
  it('match addresses computed in Rust', () => {
    const escrow = sdk.escrowPda(ids, orderId, customer);
    const listing = sdk.listingPda(ids, listingId, assistant);
    const caseKey = sdk.casePda(ids, escrow);
    const collateral = sdk.collateralPda(ids, assistant);
    const ride = sdk.ridePda(ids, customer, orderId);
    const got = {
      escrowConfig: sdk.escrowConfigPda(ids),
      marketplaceConfig: sdk.marketplaceConfigPda(ids),
      collateralConfig: sdk.collateralConfigPda(ids),
      disputeConfig: sdk.disputeConfigPda(ids),
      escrow,
      escrowVault: sdk.escrowVault(mint, escrow),
      listing,
      listingFeeVault: sdk.listingFeeVault(mint, listing),
      case: caseKey,
      bondVault: sdk.bondVault(mint, caseKey),
      resolver: sdk.resolverPda(ids),
      collateral,
      collateralVault: sdk.collateralVault(mint, collateral),
      lock: sdk.collateralLockPda(ids, collateral, caseKey),
      profile: sdk.registryProfilePda(ids, assistant),
      ridesConfig: sdk.configPda(ids.rides),
      ride,
      rideVault: sdk.rideVault(mint, ride),
      juryConfig: sdk.configPda(ids.jury),
      panel: sdk.panelPda(ids, { ride, disputedAt: 1_700_000_000n, round: 0 }),
      redraw: sdk.panelPda(ids, { ride, disputedAt: 1_700_000_000n, round: 1 }),
      pool: sdk.poolPda(ids, 3n),
      claims: sdk.claimsPda(ids, customer),
      juryResolver: sdk.juryResolverPda(ids),
      escrowProgramData: sdk.programDataPda(ids.escrow),
    };
    expect(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.toBase58()]))).toEqual(RUST);
  });

  it('seed strings match the constants in the Rust sources', () => {
    const programs = join(__dirname, '..', '..', 'contracts', 'programs');
    const src = ['escrow', 'marketplace', 'collateral', 'dispute', 'registry', 'rides', 'jury']
      .flatMap((p) => readdirSync(join(programs, p, 'src')).map((file) => join(programs, p, 'src', file)))
      .filter((file) => file.endsWith('.rs'))
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n');
    const rustSeeds = new Set([...src.matchAll(/_SEED: &\[u8\] = b"(\w+)"/g)].map((m) => m[1]));
    for (const m of src.matchAll(/seeds = \[b"(\w+)"/g)) rustSeeds.add(m[1]);
    // Program seeds, plus anchor's emit_cpi! event authority seed used for CPI'd programs' authorities.
    expect(new Set([...Object.values(sdk.SEEDS), sdk.EVENT_AUTHORITY_SEED])).toEqual(rustSeeds);
  });

  it('protocol constants match the Rust sources', () => {
    const programs = join(__dirname, '..', '..', 'contracts', 'programs');
    const read = (p: string) => readFileSync(join(programs, p, 'src', 'lib.rs'), 'utf8');
    const constant = (src: string, name: string): bigint => {
      const m = new RegExp(`pub const ${name}: \\w+ = ([\\d_ *]+);`).exec(src);
      if (!m) throw new Error(`${name} not found`);
      return m[1].split('*').reduce((acc, f) => acc * BigInt(f.trim().replace(/_/g, '')), 1n);
    };
    const escrow = read('escrow');
    const marketplace = read('marketplace');
    const dispute = read('dispute');
    expect(constant(escrow, 'WORK_TIMEOUT_SECS')).toBe(BigInt(sdk.WORK_TIMEOUT_SECS));
    expect(constant(escrow, 'CHALLENGE_WINDOW_SECS')).toBe(BigInt(sdk.CHALLENGE_WINDOW_SECS));
    expect(constant(escrow, 'DISPUTE_RESPONSE_WINDOW_SECS')).toBe(BigInt(sdk.DISPUTE_RESPONSE_WINDOW_SECS));
    expect(constant(escrow, 'AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE')).toBe(sdk.AFFIRMATIVE_ACCEPT_THRESHOLD_USDC_BASE);
    expect(constant(marketplace, 'LISTING_FEE_USDC_BASE')).toBe(sdk.LISTING_FEE_USDC_BASE);
    expect(constant(marketplace, 'DEFAULT_LISTING_DURATION_SECS')).toBe(BigInt(sdk.DEFAULT_LISTING_DURATION_SECS));
    expect(constant(marketplace, 'MAX_LISTING_DURATION_SECS')).toBe(BigInt(sdk.MAX_LISTING_DURATION_SECS));
    expect(constant(marketplace, 'MAX_TITLE_LEN')).toBe(BigInt(sdk.MAX_TITLE_LEN));
    expect(constant(dispute, 'MIN_BOND_USDC_BASE')).toBe(sdk.MIN_BOND_USDC_BASE);
    expect(constant(dispute, 'EVIDENCE_WINDOW_SECS')).toBe(BigInt(sdk.EVIDENCE_WINDOW_SECS));
    expect(constant(dispute, 'MIN_EVIDENCE_WINDOW_SECS')).toBe(BigInt(sdk.MIN_EVIDENCE_WINDOW_SECS));
    expect(constant(dispute, 'RULING_RESERVE_SECS')).toBe(BigInt(sdk.RULING_RESERVE_SECS));
    expect(constant(read('rides'), 'BASE_UNITS_PER_CENT')).toBe(sdk.BASE_UNITS_PER_CENT);
    expect(constant(read('jury'), 'VOTE_CANNOT_TELL')).toBe(BigInt(sdk.VOTE_CANNOT_TELL));
    expect(constant(read('jury'), 'VOTE_NOT_OPENED')).toBe(BigInt(sdk.VOTE_NOT_OPENED));
    expect(read('jury')).toContain(`VOTE_DOMAIN: &[u8] = b"${sdk.VOTE_DOMAIN}"`);
  });

  it('rejects ids that are not 32 bytes', () => {
    expect(() => sdk.escrowPda(ids, new Uint8Array(31), customer)).toThrow(/32 bytes/);
  });

  it('cluster config', () => {
    expect(sdk.clusterConfig('devnet').usdcMint?.toBase58()).toBe('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
    expect(sdk.clusterConfig('localnet').usdcMint).toBeNull();
    expect(sdk.clusterConfig('localnet', { rpcUrl: 'http://x' }).rpcUrl).toBe('http://x');
  });
});
