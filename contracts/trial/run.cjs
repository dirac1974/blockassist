// Temporary: runs the trial program under bankrun on the recorded beacons.
const { start } = require('solana-bankrun');
const { ComputeBudgetProgram, Keypair, Transaction, TransactionInstruction } = require('@solana/web3.js');
const { readFileSync } = require('fs');
const assert = require('assert');

const vectors = JSON.parse(readFileSync('drand/src/vectors.json'));
const points = JSON.parse(readFileSync(process.argv[2]));
const programId = Keypair.generate().publicKey;
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
const hex = (v) => Buffer.from(v, 'hex');

(async () => {
  const ctx = await start([{ name: 'drand_trial', programId }], []);
  let n = 0;
  const call = async (op, ...data) => {
    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: ++n }),
      new TransactionInstruction({ programId, keys: [], data: Buffer.concat([Buffer.from([op]), ...data]) }),
    );
    tx.recentBlockhash = (await ctx.banksClient.getLatestBlockhash())[0];
    tx.feePayer = ctx.payer.publicKey;
    tx.sign(ctx.payer);
    const { result, meta } = await ctx.banksClient.tryProcessTransaction(tx);
    return { error: result, units: Number(meta.computeUnitsConsumed), logs: meta.logMessages, size: tx.serialize().length,
      data: meta.returnData && Buffer.from(meta.returnData.data) };
  };
  const custom = (r) => { const m = /custom program error: 0x(\d)/.exec(r.error ?? ''); return m && Number(m[1]); };

  for (const b of vectors.beacons) {
    const ok = await call(0, u64(b.round), hex(b.signature));
    assert.equal(ok.error, null, ok.logs.join('\n'));
    console.log(`beacon ${b.round}: ${ok.units} CU for the transaction, ${ok.size} bytes`);
    console.log(ok.logs.filter((l) => /log:|consumption/.test(l)).join('\n'));
    const wrong = await call(0, u64(BigInt(b.round) + 1n), hex(b.signature));
    assert.equal(custom(wrong), 1, wrong.error);
    console.log(`  as the next round: refused as "not the signature", ${wrong.units} CU`);
  }
  const POINT_BUT_WRONG = ['negated point', 'the generator, on the curve but no signature', 'the hashed message itself', 'another key, secret 7'];
  for (const c of vectors.rejected.signatures) {
    const r = await call(0, u64(vectors.rejected.round), hex(c.signature));
    assert.equal(custom(r), POINT_BUT_WRONG.includes(c.name) ? 1 : 0, `${c.name}: ${r.error}`);
    console.log(`refused: ${c.name} (${custom(r) ? 'not the signature' : 'not a point'}, ${r.units} CU)`);
  }
  let max = 0;
  for (const c of vectors.maps) {
    const r = await call(2, hex(c.u));
    assert.equal(r.data.toString('hex'), c.point, c.u);
    max = Math.max(max, r.units);
  }
  console.log(`map to curve on-chain equals the RFC program for ${vectors.maps.length} field elements, at most ${max} CU`);
  const units = [];
  for (const [round, point] of [...Object.entries(points), ...vectors.rounds.map((c) => [c.round, c.point])]) {
    const r = await call(1, u64(round));
    assert.equal(r.data.toString('hex').padEnd(128, '0'), point, round);
    units.push(r.units);
  }
  units.sort((a, b) => a - b);
  console.log(`hash to curve on-chain equals the reference for ${units.length} rounds; CU min ${units[0]}, median ${units[units.length >> 1]}, max ${units.at(-1)}`);
})().catch((e) => { console.error(e); process.exit(1); });
