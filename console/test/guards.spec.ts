// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkRuling, explainChainError, type RulingContext } from '../src/lib/guards';
import { DAY, makeCase, NOW, wallets } from './fixtures';

const ctx = (over: Partial<RulingContext> = {}): RulingContext => ({
  c: makeCase(),
  escrowStatus: 'Disputed',
  configMediator: wallets.mediator,
  connectedWallet: wallets.mediator,
  route: 'direct',
  now: NOW,
  reason: 'Delivery photos show the wrong address; customer refunded.',
  evidenceMismatch: false,
  mismatchAcknowledged: false,
  ...over,
});
const codes = (x: RulingContext) => checkRuling(x).blocking.map((b) => b.code);

describe('ruling guardrails', () => {
  it('allows a ruling by the mediator after the evidence deadline', () => {
    expect(checkRuling(ctx())).toMatchObject({ ok: true, blocking: [] });
  });

  it('refuses when the connected wallet is a party (either route)', () => {
    expect(codes(ctx({ connectedWallet: wallets.customer }))).toContain('wallet-is-party');
    expect(codes(ctx({ connectedWallet: wallets.assistant, route: 'squads' }))).toContain('wallet-is-party');
  });

  it('refuses when config.mediator itself is a party (MediatorIsParty)', () => {
    expect(codes(ctx({ configMediator: wallets.assistant, connectedWallet: wallets.assistant }))).toContain('mediator-is-party');
  });

  it('refuses before the evidence deadline unless both sides submitted', () => {
    const early = makeCase({ evidenceDeadline: NOW + DAY });
    const r = checkRuling(ctx({ c: early }));
    expect(r.ok).toBe(false);
    expect(r.blocking[0]).toMatchObject({ code: 'evidence-window-open', message: expect.stringMatching(/assistant has not submitted/) });
    expect(checkRuling(ctx({ c: { ...early, assistantEvidence: 'b'.repeat(64) } })).ok).toBe(true);
  });

  it('allows at exactly the evidence deadline (on-chain: now >= evidence_deadline)', () => {
    expect(checkRuling(ctx({ c: makeCase({ evidenceDeadline: NOW }) })).ok).toBe(true);
  });

  it('refuses at and after the ruling deadline', () => {
    expect(codes(ctx({ c: makeCase({ rulingDeadline: NOW }) }))).toContain('ruling-window-elapsed');
  });

  it('direct route needs the configured mediator wallet; squads route does not', () => {
    expect(codes(ctx({ connectedWallet: wallets.stranger }))).toEqual(['not-mediator']);
    expect(codes(ctx({ connectedWallet: null }))).toEqual(['no-wallet']);
    expect(checkRuling(ctx({ connectedWallet: null, route: 'squads' })).ok).toBe(true);
  });

  it('requires a written reason', () => {
    expect(codes(ctx({ reason: '  too short  ' }))).toEqual(['reason-required']);
  });

  it('evidence mismatch blocks until acknowledged, then stays as a warning', () => {
    expect(codes(ctx({ evidenceMismatch: true }))).toEqual(['evidence-mismatch']);
    const acked = checkRuling(ctx({ evidenceMismatch: true, mismatchAcknowledged: true }));
    expect(acked.ok).toBe(true);
    expect(acked.warnings.map((w) => w.code)).toEqual(['evidence-mismatch']);
  });

  it('refuses when the escrow is no longer Disputed', () => {
    expect(codes(ctx({ escrowStatus: 'Refunded' }))).toContain('not-disputed');
  });
});

describe('chain error messages', () => {
  it('maps dispute program codes to sentences', () => {
    expect(explainChainError(new Error('failed: custom program error: 0x1776'))).toMatch(/Evidence window still open/);
    expect(explainChainError(new Error('{"InstructionError":[1,{"Custom":6005}]}'))).toMatch(/party/);
    expect(explainChainError(new Error('User rejected the request.'))).toMatch(/cancelled/);
    expect(explainChainError('other')).toBe('other');
  });
});
