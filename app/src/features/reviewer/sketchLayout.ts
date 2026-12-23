export interface Point { x: number; y: number }
interface Label extends Point { text: string }

const WIDTH = 320;
const SIDE = 40; // free space left and right of the lines
const TALLEST = 170; // of the lines alone
const ARROW = 22; // how much of the line the arrowhead covers

export const pathOf = (points: readonly Point[]): string => points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(3)} ${p.y.toFixed(3)}`).join('');
const apart = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Points close together all the way along a line. */
const along = (line: readonly Point[]): Point[] => line.slice(1).flatMap((b, i) => {
  const a = line[i]!;
  const steps = Math.ceil(apart(a, b) / 4) || 1;
  return Array.from({ length: steps + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps }));
});

/** Fits both lines into one picture, ends the driven one under its arrowhead, and finds free places for the two words. */
export function layoutSketch(driven: readonly Point[], planned: readonly Point[], words: readonly [string, string], letters: number) {
  const all = [...driven, ...planned];
  const xs = all.map((p) => p.x);
  const ys = all.map((p) => p.y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  // Crop the empty bands of a long, thin route so the line stays large.
  const [wide, high] = [Math.max(...xs) - left || 0.01, Math.max(...ys) - top || 0.01];
  const scale = Math.min((WIDTH - SIDE * 2) / wide, TALLEST / high);
  const above = 26 + letters; // room for a word over the highest point and under the lowest
  const height = high * scale + above * 2;
  const place = (p: Point): Point => ({ x: (WIDTH - wide * scale) / 2 + (p.x - left) * scale, y: above + (p.y - top) * scale });

  const line = driven.map(place);
  const start = line[0]!;
  const tip = line.at(-1)!;
  // The last bend may be shorter than the arrowhead: point the head along the way that led there.
  const kept = line.filter((p, i) => i === 0 || (i < line.length - 1 && apart(p, tip) > ARROW + 6));
  const from = kept.at(-1)!;
  const far = apart(from, tip) || 1;
  const way = { x: (tip.x - from.x) / far, y: (tip.y - from.y) / far };
  const shaft = [...kept, { x: tip.x - way.x * ARROW, y: tip.y - way.y * ARROW }];

  const plan = planned.map(place);
  const drawn = [...along(line), ...along(plan)];
  const half = (word: string) => word.length * letters * 0.31;
  /** Above, below or beside a point: wherever the word covers the least of the lines and stays clear of the other word. */
  const label = (text: string, at: Point, other?: Label): Label => {
    const wide = half(text);
    const spots = [[0, -20], [0, 18 + letters * 0.75], [wide + 22, letters * 0.35], [-wide - 22, letters * 0.35]].map(([dx, dy]) => ({
      text, x: Math.min(WIDTH - wide - 8, Math.max(wide + 8, at.x + dx!)), y: at.y + dy!,
    }));
    const covered = (l: Label) => drawn.filter((p) => Math.abs(p.x - l.x) < wide + 5 && p.y > l.y - letters * 0.8 - 5 && p.y < l.y + 8).length
      + (other && Math.abs(l.x - other.x) < wide + half(other.text) + 6 && Math.abs(l.y - other.y) < letters + 4 ? 1000 : 0);
    return spots.reduce((best, spot) => (covered(spot) < covered(best) ? spot : best));
  };
  const startWord = label(words[0], start);
  const endWord = label(words[1], tip, startWord);
  return { width: WIDTH, height, driven: shaft, plan, start, tip, turn: (Math.atan2(way.y, way.x) * 180) / Math.PI, labels: [startWord, endWord] };
}
