/**
 * The page to return to after signing in, or null for the start page. It travels in the address, where anybody can
 * write anything, so only a plain path inside the app counts.
 */
export function comeBackTo(path: unknown): string | null {
  if (typeof path !== 'string' || !/^(\/[\w~-]+)+$/.test(path)) return null;
  return path === '/me' || path === '/welcome' ? null : path; // signing out happens on Me: the next person starts at the start
}
