import { CALLS, type CallName } from './rides';
import { Message } from './solana';

/** `about`: the ride, or for the calls of jury the panel. */
export interface Action { call: CallName; about: string; args: Buffer }
export interface Signed { message: Message; blockhash: string; actions: Action[]; writes: string[] }

/**
 * Reads a message somebody else has built, or null if the town will not pay for it. The payer's key can move SOL, so it
 * signs only calls of the two programs that a rider, a driver or a neighbor makes, for this person, with itself as nothing
 * but the payer.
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
    const data = Buffer.from(instruction.data);
    const call = CALLS.find((c) => c.program === keys[instruction.programIdIndex] && c.mark.equals(data.subarray(0, 8)));
    if (!call) return null;
    const uses = [...instruction.accountKeyIndexes];
    if (uses.some((use, place) => use >= keys.length || (use === 0) !== (place === call.paysRent))) return null;
    actions.push({ call: call.name, about: keys[uses[call.about]!]!, args: data.subarray(8) });
  }
  if (actions.length === 0 || actions.length > 3 || new Set(actions.map((a) => a.about)).size !== 1) return null;
  const writes = keys.filter((_, i) => i > 0 && message.isAccountWritable(i));
  return { message, blockhash: message.recentBlockhash, actions, writes };
}
