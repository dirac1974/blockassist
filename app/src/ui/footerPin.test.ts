import { describe, expect, it } from 'vitest';
import { PINNED_CHROME, pinsFooter } from './footerPin';

const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('pinsFooter', () => {
  it('settles at once and stays, for every height, inset and window', () => {
    const wrong: string[] = [];
    for (const cramped of [true, false]) for (const inset of [0, 16, 24, 34, 48]) for (const window of range(320, 1400, 20)) for (const content of range(40, 700, 1)) {
      // What the page does: draw the footer one way, take the buttons' height out of it, decide again.
      const layout = (pinned: boolean) => ({ outer: content + (pinned ? PINNED_CHROME + inset : 16), chrome: pinned ? PINNED_CHROME + inset : 16 });
      const decide = (pinned: boolean) => { const { outer, chrome } = layout(pinned); return pinsFooter({ content: outer - chrome, inset, window, cramped }); };
      const [fromPinned, fromLoose] = [decide(true), decide(false)];
      if (fromPinned !== fromLoose || decide(fromPinned) !== fromPinned) wrong.push(`${content}/${inset}/${window}/${cramped}`);
    }
    expect(wrong).toEqual([]);
  });

  it('never lets the bar take more than its share', () => {
    for (const cramped of [true, false]) for (const window of range(320, 1400, 40)) for (const content of range(40, 700, 7)) {
      if (pinsFooter({ content, inset: 34, window, cramped })) expect(content + PINNED_CHROME + 34).toBeLessThanOrEqual(window * 0.45);
    }
  });

  it('answers the measured case: 204 of buttons in a 740 window at 200% text', () => {
    expect(pinsFooter({ content: 204, inset: 0, window: 740, cramped: true })).toBe(false);
  });
});
