import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { collateralIdl, disputeIdl, escrowIdl, IDL_PROGRAM_IDS, juryIdl, marketplaceIdl, registryIdl, ridesIdl } from '../src/index.js';

const contracts = join(__dirname, '..', '..', 'contracts');
const raw = { escrow: escrowIdl, marketplace: marketplaceIdl, collateral: collateralIdl, dispute: disputeIdl, registry: registryIdl, rides: ridesIdl, jury: juryIdl };

describe('committed IDLs', () => {
  it.each(Object.keys(raw))('src/idl/raw.ts matches contracts/idl/%s.json (run scripts/sync-idl.mjs)', (name) => {
    const committed = JSON.parse(readFileSync(join(contracts, 'idl', `${name}.json`), 'utf8'));
    expect(raw[name as keyof typeof raw]).toEqual(committed);
  });

  it.each(Object.keys(raw))('%s address matches Anchor.toml [programs.localnet] and its type file', (name) => {
    const toml = readFileSync(join(contracts, 'Anchor.toml'), 'utf8');
    const m = new RegExp(`^${name} = "(\\w+)"`, 'm').exec(toml);
    expect(m?.[1]).toBe(IDL_PROGRAM_IDS[name as keyof typeof IDL_PROGRAM_IDS].toBase58());
    const types = readFileSync(join(__dirname, '..', 'src', 'idl', `${name}.ts`), 'utf8');
    expect(types).toContain(`"address": "${m?.[1]}"`);
  });
});
