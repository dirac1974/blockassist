/** A page to return to after signing in, or null for the start page. Only a plain path inside the app counts. */
export function comeBackTo(path: unknown): string | null {
  if (typeof path !== 'string' || !/^(\/[\w~-]+)+$/.test(path)) return null;
  return path === '/me' || path === '/welcome' ? null : path; // signing out happens on Me: the next person starts at the start
}

// Not in the address of the sign-in page: that stays in the history, and names a ride of somebody who may have left.
const KEY = 'blockassist.page';
let page: string | null = null;

const session = (): Storage | null => {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
};

/** Remembers, in this tab only, the page that could not be shown because nobody is signed in. */
export function keepPage(path: string | null): void {
  page = path;
  try {
    if (path) session()?.setItem(KEY, path);
    else session()?.removeItem(KEY);
  } catch { /* full or private: it is still known until a reload */ }
}

export const forgetPage = (): void => keepPage(null);

/** The kept page. Only for the person who was here last: to anybody else it is not theirs to see. */
export function keptPage(who: { samePerson: boolean } | null): string | null {
  if (!who?.samePerson) return null;
  try { return page ?? comeBackTo(session()?.getItem(KEY)); } catch { return null; }
}
