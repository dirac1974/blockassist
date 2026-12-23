import { space } from './tokens';

export interface FooterFacts {
  content: number; // height of the buttons alone, without the bar around them
  inset: number; // home-indicator space under them
  window: number;
  cramped: boolean; // very large text or a very low window
}

/** What the pinned bar adds around its buttons: a rule and the space above and below. */
export const PINNED_CHROME = 1 + space.lg * 2;

/**
 * Pin the footer only if the whole bar leaves room for the page. Every input is the same whether the
 * footer is pinned or not, so the answer cannot flip back and forth.
 */
export const pinsFooter = ({ content, inset, window, cramped }: FooterFacts): boolean =>
  content + PINNED_CHROME + inset <= window * (cramped ? 0.3 : 0.45);
