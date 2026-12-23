// Advance widths of Overpass ExtraBold in thousandths of an em, read from the font file, so the
// largest size that fits is known before anything is drawn (no measuring, no jump).
const WIDTHS: Record<string, number> = {
  A: 730, B: 702, C: 636, D: 720, E: 633, F: 579, G: 679, H: 728, I: 300, J: 561, K: 724, L: 569, M: 811, N: 722, O: 720, P: 641, Q: 721,
  R: 698, S: 618, T: 609, U: 720, V: 692, W: 851, X: 703, Y: 698, Z: 636,
  0: 663, 1: 409, 2: 611, 3: 599, 4: 650, 5: 608, 6: 620, 7: 541, 8: 635, 9: 620, ' ': 255,
};
export const SIGN_TRACK = 0.02; // letter spacing of the plate, em
const CAP = 0.703;

export const wordWidth = (word: string) =>
  [...word.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '')].reduce((sum, ch) => sum + (WIDTHS[ch] ?? 730) / 1000 + SIGN_TRACK, 0);

/** Font size for `word` on a plate with this much room inside its border. */
export function fitSign(word: string, room: { width: number; height: number }): number {
  const byWidth = room.width / Math.max(0.5, wordWidth(word));
  const byHeight = room.height / CAP;
  return Math.floor(Math.min(byWidth, byHeight));
}
