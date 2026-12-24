import { formatUsd, type Panel, type Ride, type Role } from '@blockassist/core';
import type { useT } from '@/i18n';
import { nameOf, noneDrawn, otherSide, saidNo, turnOf, wants } from './sides';
import { whoGaveIn } from './storyOf';

type T = ReturnType<typeof useT<'problem'>>;

export function panelTitle(panel: Panel, t: T): string {
  const { phase } = panel;
  return phase === 'failed' ? t(({ '': 'panel.failed', None: 'panel.none', NoOthers: 'panel.noOthers' } as const)[noneDrawn(panel)]) : phase === 'voting' ? t('panel.deciding') : t('panel.finding');
}

/** What the page about this problem is called while the two people or the neighbors are at work, and at the end. */
function headingOf(ride: Ride, role: Role, t: T): string | null {
  const other = otherSide(role);
  const name = nameOf(ride, other);
  const { problem, state, settlement } = ride;
  if (state === 'agreeing') {
    if (saidNo(problem!, role)) return t('turn.no', { name });
    if (turnOf(problem!) !== role) return null;
    const amount = formatUsd(wants(problem!, other) ?? 0);
    return role === 'rider' ? t('turn.offers', { name, amount }) : t('turn.asks', { name, amount });
  }
  if (state === 'panel') return panelTitle(problem!.panel!, t);
  switch (settlement?.how) {
    case 'agreed': return t('result.agreed', { name });
    case 'conceded': return whoGaveIn(ride, role, t);
    case 'panel': return settlement.refundCents === 0 ? t('result.zero') : t('result.panel');
    case 'fallback': return t('result.fallback');
    default: return null;
  }
}

/** Changes whenever the page starts again at its top with another title. Your own amounts do that as well. */
export function pageOf({ state, problem }: Ride, role: Role): string {
  if (state === 'panel') return `panel ${problem!.panel!.round} ${problem!.panel!.phase}`;
  if (state === 'agreeing') return `agreeing ${problem!.offers.length} ${saidNo(problem!, role)}`;
  return state;
}

/**
 * What to say out loud when a ride changed while somebody was on its problem page. Your own doings are no news.
 * `headingSpoken`: a new page puts the reader at its heading, which says the same words already (web).
 */
export function newsOf(before: Ride, after: Ride, role: Role, t: T, headingSpoken: boolean): string {
  const other = otherSide(role);
  const news: (string | null)[] = [];
  if (!headingSpoken && pageOf(before, role) !== pageOf(after, role)) news.push(headingOf(after, role, t));
  const words = after.problem?.statement[other] ?? null;
  if (words !== null && words !== (before.problem?.statement[other] ?? null)) news.push(t('news.wrote', { name: nameOf(after, other), text: words }));
  return news.filter(Boolean).join('. ');
}
