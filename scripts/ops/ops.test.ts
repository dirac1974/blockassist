// Run after `npm run build`: node --test dist/ops.test.js
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PublicKey } from "@solana/web3.js";
import { buildAdminIx, type AdminCall } from "./build-admin-ix";
import { configLayout, IDL_DIR, PROGRAMS } from "./config-layout";

interface IdlInstruction {
  name: string;
  discriminator: number[];
  accounts: { name: string; signer?: boolean; writable?: boolean }[];
  args: { name: string; type: string }[];
}
const idl = (program: string): { address: string; instructions: IdlInstruction[]; accounts?: { name: string; discriminator: number[] }[] } =>
  JSON.parse(readFileSync(join(IDL_DIR, `${program}.json`), "utf8"));

const KEY = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const CALLS: AdminCall[] = [
  { name: "propose_admin", key: KEY },
  { name: "accept_admin" },
  { name: "set_paused", paused: true },
  { name: "set_mediator", key: KEY },
  { name: "set_fee_treasury", key: KEY },
];
const ARG_BYTES: Record<string, number> = { pubkey: 32, bool: 1 };

test("every admin call matches the IDL of every program that has it", () => {
  for (const call of CALLS) {
    let programs = 0;
    for (const name of PROGRAMS) {
      const { address, instructions } = idl(name);
      const ix = instructions.find((i) => i.name === call.name);
      if (!ix) continue;
      programs++;
      const built = buildAdminIx(new PublicKey(address), KEY, call);
      assert.deepEqual([...built.data.subarray(0, 8)], ix.discriminator, `${name}.${call.name} discriminator`);
      assert.equal(built.data.length - 8, ix.args.reduce((n, a) => n + ARG_BYTES[a.type], 0), `${name}.${call.name} argument size`);
      assert.deepEqual(
        built.accounts.map(({ name: account, signer, writable }) => ({ account, signer, writable })),
        ix.accounts.map((a) => ({ account: a.name, signer: a.signer ?? false, writable: a.writable ?? false })),
        `${name}.${call.name} accounts`,
      );
    }
    assert.ok(programs > 0, `${call.name} exists in no program`);
  }
});

test("config layouts name every authority the verifier reads", () => {
  const withConfig = PROGRAMS.filter((p) => p !== "registry");
  for (const name of withConfig) {
    const layout = configLayout(name);
    assert.ok(layout, name);
    for (const field of ["admin", "pending_admin", "usdc_mint"]) assert.ok(layout.keys[field] >= 8, `${name}.${field}`);
    const account = idl(name).accounts?.find((a) => a.name === layout.accountName);
    assert.deepEqual([...layout.discriminator], account?.discriminator, name);
  }
  assert.deepEqual(configLayout("dispute")?.keys, { admin: 8, pending_admin: 40, mediator: 72, usdc_mint: 104 });
  assert.deepEqual(configLayout("marketplace")?.keys, { admin: 8, pending_admin: 40, usdc_mint: 72, fee_treasury: 104 });
  assert.equal(configLayout("rides")?.pausedOffset, 104);
  assert.equal(configLayout("registry"), undefined);
});
