import { RIDES_CALLS, type RidesCall } from './rides';
import { ids, Message } from './solana';

export interface Action { call: RidesCall; ride: string; args: Buffer }
export interface Signed { message: Message; blockhash: string; actions: Action[]; writes: string[] }

/** Where the payer's address may stand, besides paying the fee: it also pays the rent of a new booking. */
const PAYS_RENT: Partial<Record<RidesCall, number>> = { book_ride: 0 };

/**
 * Reads a message somebody else has built, or null if the town will not pay for it. The payer's key can move SOL, so it
 * signs only calls of the rides program that a rider or a driver makes, for this person, with itself as nothing but the payer.
 * Calls of the jury program follow with the panel.
 */
export function readSigned(bytes: Buffer, payer: string, me: string): Signed | null {
  let message: Message;
  try {
    message = Message.from(bytes);
    // Another way to write the same message, or bytes left over at the end: not what the app makes.
    if (!Buffer.from(message.serialize()).equals(bytes)) return null;
  } catch {
    return null;
  }
  const keys = message.accountKeys.map(String);
  if (message.header.numRequiredSignatures !== 2 || keys[0] !== payer || keys[1] !== me || new Set(keys).size !== keys.length) return null;

  const actions: Action[] = [];
  for (const instruction of message.compiledInstructions) {
    if (keys[instruction.programIdIndex] !== String(ids.rides)) return null;
    const data = Buffer.from(instruction.data);
    const call = RIDES_CALLS.find((c) => c.mark.equals(data.subarray(0, 8)));
    if (!call) return null;
    const uses = [...instruction.accountKeyIndexes];
    if (uses.some((use, place) => use >= keys.length || (use === 0) !== (place === PAYS_RENT[call.name]))) return null;
    actions.push({ call: call.name, ride: keys[uses[call.ride]!]!, args: data.subarray(8) });
  }
  if (actions.length === 0 || actions.length > 3 || new Set(actions.map((a) => a.ride)).size !== 1) return null;
  const writes = keys.filter((_, i) => i > 0 && message.isAccountWritable(i));
  return { message, blockhash: message.recentBlockhash, actions, writes };
}
