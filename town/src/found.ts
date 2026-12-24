import type { Chain } from './chain';
import type { Programs } from './programs';
import { ids, createMint, Keypair, LOADER, MINT_BYTES, mintTo, PublicKey, sdk, sha256, signed, SystemProgram, type TransactionInstruction } from './solana';

const HOUR = 3600;
export const LISTS_BEFORE = 73 * HOUR; // the program uses lists only if they were public 72 hours before the booking
const RIDERS = 24;
const DRIVERS = 21;
const LAMPORTS = 1_000_000_000_000;

export interface Founded {
  mint: PublicKey;
  payer: Keypair;
  bank: Keypair; // makes the test dollars
  riders: Keypair[];
  drivers: Keypair[];
  lists: { epoch: bigint; riders: PublicKey[]; drivers: PublicKey[] }; // as posted, in the order the draw counts them
}

/** An upgradeable program, as `solana program deploy` leaves it. */
async function install(chain: Chain, id: PublicKey, code: Buffer, authority: PublicKey): Promise<void> {
  const dataKey = sdk.programDataPda(id);
  const head = Buffer.alloc(45);
  head.writeUInt32LE(3, 0);
  head[12] = 1;
  authority.toBuffer().copy(head, 13);
  await chain.set(dataKey.toBase58(), { lamports: LAMPORTS, data: Buffer.concat([head, code]), owner: LOADER.toBase58() });
  const program = Buffer.alloc(36);
  program.writeUInt32LE(2, 0);
  dataKey.toBuffer().copy(program, 4);
  await chain.set(id.toBase58(), { lamports: LAMPORTS, data: program, owner: LOADER.toBase58(), executable: true });
}

/**
 * A new chain up to the moment when the first ride can be booked, at `opensAt` (seconds). All keys are made here, kept
 * in memory only, and gone when the service stops. `me` is on the first list of riders, like the other 24.
 */
export async function found(chain: Chain, programs: Programs, me: PublicKey, opensAt: number, startCents: number, newKey: () => Keypair): Promise<Founded> {
  const [payer, bank, mint, operator, approver] = Array.from({ length: 5 }, newKey) as [Keypair, Keypair, Keypair, Keypair, Keypair];
  const riders = Array.from({ length: RIDERS }, newKey);
  const drivers = Array.from({ length: DRIVERS }, newKey);
  const send = async (instructions: TransactionInstruction[], ...signers: Keypair[]): Promise<void> => {
    const done = await chain.send(signed(await chain.blockhash(), instructions, [payer, ...signers]).bytes);
    if (!done.ok) throw new Error(`The town could not be founded: ${done.old ? 'old blockhash' : `${done.reason} ${done.program}`}`);
  };

  await chain.setTime(opensAt - LISTS_BEFORE);
  for (const key of [payer, bank]) await chain.set(key.publicKey.toBase58(), { lamports: LAMPORTS, owner: SystemProgram.programId.toBase58() });
  await install(chain, ids.rides, programs.rides, bank.publicKey);
  await install(chain, ids.jury, programs.jury, bank.publicKey);
  await chain.founded(); // from here on only transactions change anything

  await send(createMint(payer.publicKey, mint.publicKey, bank.publicKey, await chain.rent(MINT_BYTES)), mint);
  await send([
    sdk.ridesInitializeConfigIx(ids, { authority: bank.publicKey, usdcMint: mint.publicKey, admin: bank.publicKey }),
    sdk.juryInitializeConfigIx(ids, { authority: bank.publicKey, admin: bank.publicKey, operator: operator.publicKey, approver: approver.publicKey }),
  ], bank, approver);

  const epoch = 0n;
  const role = { payer: payer.publicKey, operator: operator.publicKey, epoch };
  await send([sdk.startPoolIx(ids, role)], operator);
  const lists = { riders: [me, ...riders.map((k) => k.publicKey)], drivers: drivers.map((k) => k.publicKey) };
  for (const instruction of sdk.addToPoolIxs(ids, { ...role, ...lists })) await send([instruction], operator);
  await send([sdk.submitPoolIx(ids, { ...role, eligibility: sha256(Buffer.from('Test keys on one computer. Nobody was checked.')) })], operator);
  const account = (await chain.accounts([sdk.poolPda(ids, epoch).toBase58()]))[0];
  const pool = sdk.decodePool(Buffer.from(account!.data, 'base64'));
  const { content } = sdk.reviewPool(sha256, pool, null);
  await send([sdk.approvePoolIx(ids, { approver: approver.publicKey, epoch, content })], approver);

  await chain.setTime(opensAt);
  await send(mintTo(payer.publicKey, mint.publicKey, bank.publicKey, me, startCents), bank);
  return { mint: mint.publicKey, payer, bank, riders, drivers, lists: { epoch, riders: pool.riders, drivers: pool.drivers } };
}
