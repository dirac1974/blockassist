import { formatUsd, type Ride, type Role } from '@blockassist/core';
import type { useT } from '@/i18n';
import { nameOf, otherSide, turnOf, wants } from './sides';
import { whoGaveIn } from './storyOf';

type T = ReturnType<typeof useT<'problem'>>;

/** What the page about this problem is called while the two people or the neighbors are at work, and at the end. */
function headingOf(ride: Ride, role: Role, t: T): string | null {
  const other = otherSide(role);
  const name = nameOf(ride, other);
  const { problem, state, settlement } = ride;
  if (state === 'agreeing') {
    if (turnOf(problem!) !== role) return null;
    const amount = formatUsd(wants(problem!, other) ?? 0);
    return role === 'rider' ? t('turn.offers', { name, amount }) : t('turn.asks', { name, amount });
  }
  if (state === 'panel') return problem!.panel!.phase === 'seating' ? t('panel.finding') : t('panel.deciding');
  switch (settlement?.how) {
    case 'agreed': return t('result.agreed', { name });
    case 'conceded': return whoGaveIn(ride, role, t);
    case 'panel': return t('result.panel');
    case 'fallback': return t('result.fallback');
    default: return null;
  }
}

const pageOf = ({ state, problem }: Ride): string => (state === 'panel' ? `panel ${problem!.panel!.round} ${problem!.panel!.phase}` : state);

/**
 * What to say out loud when a ride changed while somebody was on its problem page. Your own doings are no news.
 * `headingSpoken`: a new page puts the reader at its heading, which says the same words already (web).
 */
export function newsOf(before: Ride, after: Ride, role: Role, t: T, headingSpoken: boolean): string {
  const other = otherSide(role);
  const news: (string | null)[] = [];
  if (pageOf(before) !== pageOf(after)) news.push(headingSpoken ? null : headingOf(after, role, t));
  else if (after.state === 'agreeing' && after.problem!.offers.length > before.problem!.offers.length) news.push(headingOf(after, role, t));
  const words = after.problem?.statement[other] ?? null;
  if (words !== null && words !== (before.problem?.statement[other] ?? null)) news.push(t('news.wrote', { name: nameOf(after, other), text: words }));
  return news.filter(Boolean).join('. ');
}
