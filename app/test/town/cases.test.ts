import { describe, expect, it } from 'vitest';
import type { CaseFile } from '../../../town/protocol';
import { checkCase, checkFile, nextMove } from '../../src/adapters/town/cases';
import { NotGenuine, decodeRide } from '../../src/adapters/town/chain/accounts';
import { addressOf, fromBase64, toBase64, type Address } from '../../src/adapters/town/chain/bytes';
import { decodePanel, panelAddress, sealOf, type ChainPanel } from '../../src/adapters/town/chain/jury';
import { NOTHING_ANNOUNCED, NOTHING_DRAWN, type Case } from '../../src/adapters/town/world';
import recorded from '../../../town/examples/panels.json';

// What a town may show a neighbor, and what this phone sends for them. The ride and its panel are recorded from the real programs.
const [id] = recorded.keys as [Address];
const account = (step: keyof typeof recorded.steps, i: number) => { const { owner, data } = recorded.steps[step].accounts[i]!; return { owner, data: fromBase64(data) }; };
const ride = decodeRide(account('seated', 0));
const words = { en: 'Words', es: 'Palabras' };
const file: CaseFile = {
  kind: 'very_late', when: words, planned: { miles: 2, minutes: 9 }, actual: { miles: 2, minutes: 12 }, pickupLateMinutes: 10, askedCents: 500,
  sketch: [{ x: 0, y: 0.5 }, { x: 1, y: 1 }], plannedSketch: [], statements: { rider: words, driver: null },
} as CaseFile;

describe('a case', () => {
  const stranger = addressOf(new Uint8Array(32).fill(9));
  const drawn = decodePanel(account('seated', 1)).invited[0]!;
  const one: Case = {
    id, round: 0, file, account: toBase64(account('seated', 0).data), ballot: null, left: false, ...NOTHING_DRAWN(), panels: [toBase64(account('seated', 1).data)],
    announced: { ...NOTHING_ANNOUNCED, disputed: { by: 'rider', askedCents: 500, at: 0 } },
  };

  it('is about a ride of two others on this chain, and the amount that was really asked for', () => {
    checkCase(one, ride.mint, drawn);
    expect(() => checkCase({ ...one, id: stranger }, ride.mint, drawn)).toThrow(NotGenuine); // a ride shown under another address
    expect(() => checkCase(one, stranger, drawn)).toThrow(NotGenuine); // other dollars
    expect(() => checkCase(one, ride.mint, ride.rider)).toThrow(NotGenuine);
    expect(() => checkCase(one, ride.mint, ride.driver)).toThrow(NotGenuine);
    expect(() => checkCase({ ...one, file: { ...file, askedCents: 501 } }, ride.mint, drawn)).toThrow(NotGenuine);
  });

  it('is shown only to somebody who was drawn; before anything is asked, that is not known yet', () => {
    expect(() => checkCase(one, ride.mint, stranger)).toThrow(NotGenuine);
    expect(() => checkCase({ ...one, panels: [] }, ride.mint, drawn)).toThrow(NotGenuine);
    checkCase({ ...one, file: null, panels: [] }, ride.mint, stranger);
  });

  it('has nothing in it that the page cannot show', () => {
    checkFile(file);
    const wrong = [
      { kind: 'murder' }, { when: { en: 'Words' } }, { when: null }, { planned: { miles: -1, minutes: 1 } }, { actual: { miles: 1, minutes: Infinity } }, { pickupLateMinutes: '10' }, { askedCents: 1.5 },
      { sketch: [{ x: 2, y: 0 }] }, { plannedSketch: [{ x: 0, y: -0.1 }] }, { statements: { rider: 'Words', driver: null } },
    ];
    for (const change of wrong) expect(() => checkFile({ ...file, ...change } as CaseFile), JSON.stringify(change)).toThrow(NotGenuine);
  });
});

describe('what this phone sends for a neighbor', () => {
  const panel = decodePanel(account('seated', 1));
  const seat = panel.reviewers.findIndex((who) => who !== null);
  const me = panel.reviewers[seat]!;
  const ballot = { vote: 2, salt: toBase64(new Uint8Array(32).fill(7)) };
  const seal = sealOf(panelAddress(panel), panel.round, me, ballot.vote, fromBase64(ballot.salt));
  const move = (change: Partial<ChainPanel>, now: number) => nextMove({ ...panel, ...change }, ride, ballot, me, now);
  const unseated = { reviewers: panel.reviewers.map(() => null), claimed: panel.claimed.map(() => false) };
  const mineSealed = panel.reviewers.map((_, i) => (i === seat ? seal : null));
  const allSealed = panel.reviewers.map((who, i) => (who === null ? null : i === seat ? seal : new Uint8Array(32).fill(1)));

  it('says yes, seals and opens, each only in its time', () => {
    expect(move(unseated, panel.claimBy - 1)).toBe('claim');
    expect(move(unseated, panel.claimBy)).toBeNull();
    expect(move({}, panel.sealBy - 1)).toBe('seal');
    expect(move({}, panel.sealBy)).toBeNull();
    expect(move({ sealed: allSealed }, panel.claimBy + 1)).toBe('open');
    expect(move({ sealed: mineSealed }, panel.sealBy)).toBe('open');
    expect(move({ sealed: allSealed }, panel.openBy)).toBeNull();
  });

  it('opens nothing while others can still seal theirs', () => {
    expect(move({ sealed: mineSealed }, panel.sealBy - 1)).toBeNull();
  });

  it('does not open a seal it has not made', () => {
    expect(() => move({ sealed: allSealed.map((s) => s && new Uint8Array(32).fill(1)) }, panel.sealBy)).toThrow(NotGenuine);
  });

  it('sends nothing for somebody who was not drawn, or once the ride is decided', () => {
    expect(() => nextMove(panel, ride, ballot, ride.rider, panel.claimBy - 1)).toThrow(NotGenuine);
    expect(nextMove(panel, { ...ride, state: 'settled' }, ballot, me, panel.sealBy - 1)).toBeNull();
  });
});
