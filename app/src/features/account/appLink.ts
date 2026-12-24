/** A name that anybody's phone can find: not this computer, and not a number, which is how one is reached at home. */
const canBeFound = (host: string): boolean => /^[\w-]+(\.[\w-]+)+$/.test(host) && !/^[\d.]+$/.test(host) && !/\.(localhost|local|lan|internal)$/i.test(host);

/**
 * The plain address of the app, or null if there is none that a friend could open. `host`: where this page runs, or null
 * in an app from a store. A copy on somebody's own computer hands out nothing, whatever its setting says.
 */
export function appLink(setting: string | undefined, host: string | null): string | null {
  const text = setting?.trim() ?? '';
  if (/[?#@\s]/.test(text) || (host !== null && !canBeFound(host))) return null; // nothing that could tell who invited whom
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || !canBeFound(url.hostname)) return null;
    return url.pathname === '/' ? url.origin : url.href;
  } catch {
    return null;
  }
}

/** The person closed the share window, or it is still open from the tap before. Neither is an error. */
export const nothingWrong = (error: unknown): boolean => ['AbortError', 'InvalidStateError'].includes((error as Error | null)?.name ?? '');
