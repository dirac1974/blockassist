import { rideView } from './view';
import { linesOf } from './lines';
import { reviewCase } from './cases';
import { NOTHING_DRAWN, type Part, type World } from './world';

/** Null for anything that is not a complete saved world: it must be possible to show every ride and every line in it. */
export function readWorld(text: string | null): World | null {
  if (!text) return null;
  try {
    const world = JSON.parse(text) as World;
    if (world.version !== 1 || typeof world.stamp.revision !== 'number' || typeof world.stamp.life !== 'string' || typeof world.stamp.by !== 'string') return null;
    const parts: Part[] = [world, ...world.accounts.flatMap((a) => a.part ?? [])];
    for (const part of parts) {
      // Saved before there were neighbors here.
      for (const entry of [...part.entries, ...(part.request ? [part.request] : [])]) Object.assign(entry, { ...NOTHING_DRAWN(), ...entry });
      part.cases ??= [];
      part.creditCents ??= 0;
      for (const entry of [...part.entries, ...(part.request ? [part.request] : [])]) rideView(entry, { offset: 0, lang: 'en', now: 0 });
      for (const one of part.cases) reviewCase(one, { offset: 0, lang: 'en', now: 0 }, '');
      linesOf(part);
      if (!Number.isSafeInteger(part.after) || typeof part.desk.online !== 'boolean' || !Array.isArray(part.quotes) || part.me === undefined) return null;
    }
    return world.signedIn === null || world.accounts.some((a) => a.id === world.signedIn) ? world : null;
  } catch {
    return null;
  }
}
