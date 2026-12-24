import { describe, expect, it } from 'vitest';
import type { CaseFile } from '../../../town/protocol';
import { checkCase, checkFile, nextMove, reviewCase } from '../../src/adapters/town/cases';
import { NotGenuine, decodeRide, type ChainRide } from '../../src/adapters/town/chain/accounts';
import { addressOf, fromBase64, toBase64, type Address } from '../../src/adapters/town/chain/bytes';
import { decodePanel, panelAddress, sealOf, type ChainPanel } from '../../src/adapters/town/chain/jury';
import { NOTHING_ANNOUNCED, NOTHING_DRAWN, type Case } from '../../src/adapters/town/world';
import { rideData } from './fakeTown';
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

describe('a neighbor whose group could not decide', () => {
  // Recorded from the real programs: in the first group only two votes were opened, 0 and 5000. Then a second group decided, and somebody there said 5000 too.
  const first = decodePanel(account('failed', 1));
  const me = first.reviewers[1]!;
  const panelsAt = (step: 'sealed' | 'failed' | 'drawn_again' | 'opened') => [1, 2].flatMap((i) => (recorded.steps[step].accounts[i] ? [toBase64(account(step, i).data)] : []));
  const at = (step: Parameters<typeof panelsAt>[0], who = me, round: 0 | 1 = 0): Case => ({
    id, round, file, account: toBase64(account(step, 0).data), ballot: { vote: 2, salt: toBase64(new Uint8Array(32).fill(7)) }, left: false, ...NOTHING_DRAWN(), panels: panelsAt(step),
    announced: { ...NOTHING_ANNOUNCED, disputed: { by: 'rider', askedCents: 500, at: 0 }, settled: step === 'opened' ? { how: 'panel', riderCents: 500, driverCents: 500, feeCents: 0, at: 0 } as never : null },
  });
  const shown = (one: Case, who = me, now = first.openBy + 60) => reviewCase(one, { offset: 0, lang: 'en', now: now * 1000 }, who)!;

  it('sees that, as soon as it is certain and also after others have decided', () => {
    expect(first.votes[1]).toBe(2); // their vote was opened: nothing is lost, and they have missed nothing
    expect(shown(at('failed'), me, first.openBy - 1).seat).toBe('seated'); // others may still open theirs
    expect(shown(at('failed')).seat).toBe('group_undecided');
    expect(shown(at('drawn_again')).seat).toBe('group_undecided');
    expect(shown(at('opened'))).toMatchObject({ seat: 'group_undecided', myVote: 5000, result: { votes: [0, 2500, 5000, 7500, 'cannot_tell'] } });
    expect(shown(at('opened'), me, first.openBy - 1).seat).toBe('group_undecided'); // whatever the clock says: these votes are not from their group
  });

  it('is told apart from somebody whose vote was never opened, and from those whose votes were counted', () => {
    expect(shown(at('opened', first.reviewers[2]!), first.reviewers[2]!).seat).toBe('missed');
    const second = decodePanel(account('opened', 2));
    for (const who of second.reviewers) expect(shown(at('opened', who!, 1), who!, second.openBy).seat).toBe('seated');
  });

  it('is never shown a vote of their own that this phone did not give', () => {
    checkCase(at('sealed'), ride.mint, me); // not opened yet
    checkCase(at('failed'), ride.mint, me);
    checkCase({ ...at('failed'), ballot: null }, ride.mint, me);
    expect(() => checkCase({ ...at('failed'), ballot: { ...at('failed').ballot!, vote: 3 } }, ride.mint, me)).toThrow(NotGenuine);
  });
});

describe('a case that the two people settle themselves while the neighbors vote', () => {
  const panel = decodePanel(account('sealed', 1));
  const me = panel.reviewers[1]!;
  const ended = (how: 'agreement' | 'concession', by: 'rider' | 'driver' | null, change: Partial<ChainRide> = {}): Case => ({
    id, round: 0, file, account: toBase64(rideData({ ...ride, state: 'settled', settledAt: panel.sealBy - 60, ...change })), ballot: { vote: 2, salt: '' }, left: false,
    ...NOTHING_DRAWN(), panels: [toBase64(account('sealed', 1).data)],
    announced: { ...NOTHING_ANNOUNCED, settled: { how, by, riderCents: 300, driverCents: 700, at: 0 } },
  });
  const shown = (one: Case, now: number) => reviewCase(one, { offset: 0, lang: 'en', now: now * 1000 }, me)!;

  it('says how it ended and does not say that an answer came too late', () => {
    for (const now of [panel.sealBy - 1, panel.openBy + 1]) {
      expect(shown(ended('concession', 'driver'), now)).toMatchObject({ seat: 'not_needed', phoneMustSend: false, result: { how: 'conceded', gaveIn: 'driver', refundCents: 300 } });
      expect(shown(ended('concession', 'rider'), now).result).toMatchObject({ how: 'conceded', gaveIn: 'rider' });
      expect(shown(ended('agreement', null), now)).toMatchObject({ seat: 'not_needed', result: { how: 'agreed', gaveIn: null } });
    }
  });

  it('knows until then that this phone still has something to do', () => {
    const waiting: Case = { ...ended('agreement', null), account: toBase64(account('sealed', 0).data), announced: NOTHING_ANNOUNCED };
    const open = { ...panel, votes: panel.votes.map(() => null) };
    expect(open.sealed[1]).not.toBeNull();
    expect(shown(waiting, panel.sealBy - 1)).toMatchObject({ seat: 'seated', phoneMustSend: true, result: null });
    expect(shown(waiting, panel.openBy).phoneMustSend).toBe(false);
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
    expect(move({ sealed: allSealed }, panel.sealBy - 1)).toBeNull(); // the program would take it, but this phone cannot know that all of these seals are real
    expect(move({ sealed: allSealed }, panel.sealBy)).toBe('open');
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
