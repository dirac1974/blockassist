const ROOM = 20; // letters that fit on a map sign

/** A place name for a small map sign: cut at a comma or between words, never inside one. The page itself has the whole name. */
export function signName(name: string): string {
  if (name.length <= ROOM) return name;
  const first = name.split(',')[0]!.trim();
  if (first.length <= ROOM) return first;
  const cut = first.lastIndexOf(' ', ROOM - 1);
  return cut > 0 ? `${first.slice(0, cut)}…` : first;
}
