import { ids, PublicKey, sdk, sha256, type TransactionInstruction } from '../src/solana';
import type { Phone } from './phone';

/** What the phone of a neighbor does, for the panel of one round of a ride. */
export function jury(phone: Phone, ride: string, round = 0) {
  const reviewer = phone.key.publicKey;
  const ref = async () => ({ ride: new PublicKey(ride), disputedAt: BigInt((await phone.ride(ride)).disputedAt!), round });
  /** As the app would: other code writes the call, the phone only signs and sends it. */
  const send = async (i: TransactionInstruction) => phone.town.send(await phone.sign([{
    program: String(i.programId), accounts: i.keys.map((k) => ({ address: String(k.pubkey), signs: k.isSigner, changes: k.isWritable })), data: i.data,
  }]));
  return {
    claim: async () => send(sdk.claimSeatIx(ids, { ...await ref(), payer: new PublicKey(phone.info.payer), reviewer })),
    async seal(vote: number, salt: Uint8Array) {
      const by = { ...await ref(), reviewer };
      return send(sdk.commitVoteIx(ids, { ...by, commitment: sha256(sdk.voteCommitmentBytes(ids, { ...by, vote, salt })) }));
    },
    open: async (seat: number, vote: number, salt: Uint8Array) => send(sdk.openVoteIx(ids, { ...await ref(), signer: reviewer, seat, vote, salt })),
    seat: async () => (await phone.panel(ride, round))!.reviewers.map(String).indexOf(phone.me),
  };
}
