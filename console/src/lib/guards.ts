import { isoTime } from './format';
import type { CaseSummary } from './sla';

export type Route = 'direct' | 'squads';

export interface RulingContext {
  c: CaseSummary;
  escrowStatus: string | null;
  configMediator: string | null;
  connectedWallet: string | null;
  route: Route;
  now: number;
  reason: string;
  evidenceMismatch: boolean;
  mismatchAcknowledged: boolean;
}

export interface Problem {
  code: string;
  message: string;
}

export interface GuardResult {
  ok: boolean;
  blocking: Problem[];
  warnings: Problem[];
}

export const MIN_REASON_CHARS = 20;

// Mirrors the checks in contracts/programs/dispute rule() (MediatorIsParty, RulingWindowElapsed,
// EvidenceWindowOpen) plus the console's own rules, so the mediator sees a sentence, not an error code.
export function checkRuling(x: RulingContext): GuardResult {
  const blocking: Problem[] = [];
  const warnings: Problem[] = [];
  const { c } = x;
  const parties = [c.customer, c.assistant];

  if (x.connectedWallet && parties.includes(x.connectedWallet)) {
    blocking.push({ code: 'wallet-is-party', message: 'The connected wallet is a party to this case. A party may never rule on their own dispute.' });
  }
  if (x.configMediator && parties.includes(x.configMediator)) {
    blocking.push({ code: 'mediator-is-party', message: 'The configured mediator key is a party to this case; the program rejects the ruling (MediatorIsParty). Escalate to the admin.' });
  }
  if (!x.configMediator) {
    blocking.push({ code: 'no-config', message: 'Dispute config not loaded; cannot tell who the mediator is.' });
  }
  if (x.escrowStatus !== null && x.escrowStatus !== 'Disputed') {
    blocking.push({ code: 'not-disputed', message: `Escrow is ${x.escrowStatus}, not Disputed; there is nothing to rule on.` });
  }
  if (x.now >= c.rulingDeadline) {
    blocking.push({
      code: 'ruling-window-elapsed',
      message: `The ruling deadline passed at ${isoTime(c.rulingDeadline)}. No ruling is possible; the escrow refunds the customer via expire_dispute.`,
    });
  }
  const bothSubmitted = c.customerEvidence !== null && c.assistantEvidence !== null;
  if (x.now < c.evidenceDeadline && !bothSubmitted) {
    const missing = [c.customerEvidence === null ? 'customer' : null, c.assistantEvidence === null ? 'assistant' : null].filter(Boolean).join(' and ');
    blocking.push({
      code: 'evidence-window-open',
      message: `Evidence window is open until ${isoTime(c.evidenceDeadline)} and the ${missing} has not submitted. Ruling opens at the deadline or when both sides have submitted.`,
    });
  }
  if (x.route === 'direct') {
    if (!x.connectedWallet) blocking.push({ code: 'no-wallet', message: 'Connect the mediator wallet to sign, or use Export for Squads.' });
    else if (x.configMediator && x.connectedWallet !== x.configMediator) {
      blocking.push({ code: 'not-mediator', message: `The connected wallet is not the configured mediator (${x.configMediator}). Use Export for Squads if the mediator is a multisig vault.` });
    }
  }
  if (x.reason.trim().length < MIN_REASON_CHARS) {
    blocking.push({ code: 'reason-required', message: `Write the reason for the ruling (at least ${MIN_REASON_CHARS} characters).` });
  }
  if (x.evidenceMismatch) {
    const w = { code: 'evidence-mismatch', message: 'Evidence verification found a mismatch or unverified files. Review it before ruling.' };
    if (x.mismatchAcknowledged) warnings.push(w);
    else blocking.push({ ...w, message: `${w.message} Tick the acknowledgement to proceed.` });
  }
  return { ok: blocking.length === 0, blocking, warnings };
}

// Anchor custom error codes of the dispute program (6000 + index in DisputeError).
const DISPUTE_ERRORS: Record<number, string> = {
  6000: 'Evidence submission deadline has passed.',
  6002: 'Signer is not the configured mediator.',
  6004: 'Escrow is not in the Disputed state.',
  6005: 'The mediator may not be a party to the case.',
  6006: 'Evidence window still open and not both parties have submitted.',
  6007: 'The dispute response window has elapsed; no ruling possible.',
  6009: 'Mint is not the configured USDC mint.',
  6012: 'Collateral accounts missing or not matching the case.',
};

export function explainChainError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text);
  const dec = /"Custom":\s*(\d+)/.exec(text) ?? /Error Number: (\d+)/.exec(text);
  const code = hex ? parseInt(hex[1], 16) : dec ? Number(dec[1]) : null;
  if (code !== null && DISPUTE_ERRORS[code]) return `${DISPUTE_ERRORS[code]} (program error ${code})`;
  if (/User rejected/i.test(text)) return 'Signing was cancelled in the wallet.';
  return text;
}
