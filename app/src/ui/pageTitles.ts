// Browser tab titles, by route. The key is the route with groups and [id] removed. They stay in the browser's history,
// where others may look: so the safety page is only called Help there. On the page itself its heading says what it is.
const TITLES = {
  '': 'page.home', welcome: 'page.welcome', help: 'page.help',
  ride: 'page.ride', 'ride/pickup': 'page.pickup', 'ride/price': 'page.price', 'ride/live': 'page.live', 'ride/done': 'page.done',
  rides: 'page.rides', receipt: 'page.receipt', problem: 'page.problem', safety: 'page.help', 'safety/notes': 'page.notes',
  review: 'page.review', 'review/case': 'page.case', community: 'page.community',
  drive: 'page.drive', 'drive/earnings': 'page.earnings', 'drive-setup': 'page.setup',
  me: 'page.me', 'me/places': 'page.places', 'me/people': 'page.people', 'me/needs': 'page.needs', 'me/balance': 'page.balance', 'me/money': 'page.money', 'me/invite': 'page.invite',
} as const;
export type PageTitleKey = (typeof TITLES)[keyof typeof TITLES];

export function pageTitleKey(segments: readonly string[]): PageTitleKey {
  const parts = segments.filter((s) => !s.startsWith('(') && s !== 'index');
  const route = parts.join('/') === 'review/[id]' ? 'review/case' : parts.filter((s) => !s.startsWith('[')).join('/');
  return TITLES[route as keyof typeof TITLES] ?? 'page.lost';
}

/** What a title is about, without the minutes that tick: "6 minutes away" and "1 minute away" are the same page. */
export const pageSubject = (title: string) => title.replace(/\d+\s*\S*/g, '#');
