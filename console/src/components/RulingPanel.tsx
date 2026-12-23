import { useState } from 'react';
import type { RecordResult, RulingRecord } from '../lib/backend';
import { short, usd } from '../lib/format';
import { checkRuling, explainChainError, MIN_REASON_CHARS, type Route } from '../lib/guards';
import type { SquadsExport } from '../lib/ruling';
import type { CaseSummary } from '../lib/sla';

export interface RulingActions {
  // Records the decision and reason (must succeed before anything is signed or exported).
  record: (r: RulingRecord) => Promise<RecordResult>;
  // Direct route: builds via the SDK, signs with the connected wallet, returns the signature.
  signDirect: (refundCustomer: boolean) => Promise<string>;
  attachSignature: (id: number, signature: string) => Promise<void>;
  // Squads route: builds via the SDK with config.mediator as signer; never signs.
  exportSquads: (refundCustomer: boolean) => Promise<SquadsExport>;
}

export interface RulingPanelProps {
  c: CaseSummary;
  escrowStatus: string | null;
  configMediator: string | null;
  mediatorIsOnCurve: boolean | null;
  connectedWallet: string | null;
  now: number;
  evidenceMismatch: boolean;
  evidenceCheck: Record<string, string>;
  actions: RulingActions;
}

type Outcome =
  | { kind: 'signed'; signature: string; recordWarning: string | null }
  | { kind: 'exported'; data: SquadsExport }
  | { kind: 'error'; message: string; migration?: boolean };

export function RulingPanel(p: RulingPanelProps) {
  const [refundCustomer, setRefundCustomer] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [ack, setAck] = useState(false);
  const [route, setRoute] = useState<Route>(p.mediatorIsOnCurve === false ? 'squads' : 'direct');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const guard = checkRuling({
    c: p.c,
    escrowStatus: p.escrowStatus,
    configMediator: p.configMediator,
    connectedWallet: p.connectedWallet,
    route,
    now: p.now,
    reason,
    evidenceMismatch: p.evidenceMismatch,
    mismatchAcknowledged: ack,
  });
  const canProceed = guard.ok && refundCustomer !== null && !busy;
  const recipient = refundCustomer ? p.c.customer : p.c.assistant;
  const recipientRole = refundCustomer ? 'customer (refund)' : 'assistant (release)';

  async function execute() {
    if (refundCustomer === null) return;
    setBusy(true);
    setOutcome(null);
    try {
      const rec = await p.actions.record({
        escrow: p.c.escrow,
        mediatorWallet: route === 'direct' ? p.connectedWallet ?? '' : p.configMediator ?? '',
        refundCustomer,
        amountBase: (p.c.amountBase ?? 0n).toString(),
        recipientWallet: recipient,
        reason,
        route,
        evidenceCheck: p.evidenceCheck,
      });
      if (!rec.ok) {
        setOutcome({
          kind: 'error',
          migration: rec.missingTable,
          message: rec.missingTable
            ? 'The ruling record table (mediator_rulings) does not exist yet. Apply console/supabase/proposed/mediator_rulings.sql via a backend migration; the console will not rule without a stored reason.'
            : `Could not store the ruling reason: ${rec.message}`,
        });
        return;
      }
      if (route === 'direct') {
        const signature = await p.actions.signDirect(refundCustomer);
        let recordWarning: string | null = null;
        try {
          await p.actions.attachSignature(rec.id, signature);
        } catch (e) {
          recordWarning = `Ruling is on-chain but the signature was not saved to the record: ${(e as Error).message}`;
        }
        setOutcome({ kind: 'signed', signature, recordWarning });
      } else {
        setOutcome({ kind: 'exported', data: await p.actions.exportSquads(refundCustomer) });
      }
    } catch (e) {
      setOutcome({ kind: 'error', message: explainChainError(e) });
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section className="ruling" aria-label="ruling">
      <h3>Ruling</h3>
      <fieldset disabled={busy}>
        <legend>Decision</legend>
        <label>
          <input type="radio" name="decision" checked={refundCustomer === true} onChange={() => setRefundCustomer(true)} /> Refund customer ({short(p.c.customer)})
        </label>
        <label>
          <input type="radio" name="decision" checked={refundCustomer === false} onChange={() => setRefundCustomer(false)} /> Release to assistant ({short(p.c.assistant)})
        </label>
      </fieldset>
      <label className="block">
        Written reason (stored with the ruling, min {MIN_REASON_CHARS} characters)
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={4000} aria-label="reason" />
      </label>
      <fieldset disabled={busy}>
        <legend>Route</legend>
        <label>
          <input type="radio" name="route" checked={route === 'direct'} onChange={() => setRoute('direct')} /> Sign with connected wallet (must be config.mediator)
        </label>
        <label>
          <input type="radio" name="route" checked={route === 'squads'} onChange={() => setRoute('squads')} /> Export for Squads (no signing)
        </label>
        {p.mediatorIsOnCurve === false && <p className="muted">config.mediator is off-curve (a PDA, e.g. a Squads vault): use Export for Squads.</p>}
      </fieldset>
      {p.evidenceMismatch && (
        <label className="block warn strong">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I have reviewed the evidence mismatch and still want to rule.
        </label>
      )}
      {guard.blocking.length > 0 && (
        <ul className="refusals" aria-label="ruling refused">
          {guard.blocking.map((b) => <li key={b.code} data-code={b.code}>{b.message}</li>)}
        </ul>
      )}
      {guard.warnings.map((w) => <p key={w.code} className="warn">{w.message}</p>)}
      <button disabled={!canProceed} onClick={() => setConfirming(true)}>
        {route === 'direct' ? 'Review and sign…' : 'Review and export…'}
      </button>

      {confirming && refundCustomer !== null && (
        <div role="dialog" aria-modal="true" aria-label="confirm ruling" className="dialog">
          <h4>Confirm ruling</h4>
          <p className="big">
            Pay <strong>{usd(p.c.amountBase)}</strong> to the <strong>{recipientRole}</strong>
          </p>
          <p>Recipient wallet: <code>{recipient}</code></p>
          <p>Bond {usd(p.c.bondBase)} also goes to the winner; the assistant's locked collateral is unlocked.</p>
          <p>Escrow: <code>{p.c.escrow}</code></p>
          <p>Route: {route === 'direct' ? `sign now with ${p.connectedWallet}` : `export for Squads vault ${p.configMediator}`}</p>
          <p className="muted">This is final on-chain. There is no appeal in the program.</p>
          <div className="row">
            <button onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
            <button className="danger" onClick={execute} disabled={busy}>{busy ? 'Working…' : route === 'direct' ? 'Confirm and sign' : 'Confirm and export'}</button>
          </div>
        </div>
      )}

      {outcome?.kind === 'error' && <p className="error" role="alert">{outcome.message}</p>}
      {outcome?.kind === 'signed' && (
        <div className="ok" role="status">
          Ruling sent: <code>{outcome.signature}</code>
          {outcome.recordWarning && <p className="warn">{outcome.recordWarning}</p>}
        </div>
      )}
      {outcome?.kind === 'exported' && <SquadsOutput data={outcome.data} />}
    </section>
  );
}

function SquadsOutput({ data }: { data: SquadsExport }) {
  return (
    <div className="squads" role="status">
      <p>Create a vault transaction in Squads for vault <code>{data.vault}</code> from this message, then have the members review the instruction list below before approving.</p>
      <label className="block">
        Transaction message (base58)
        <textarea readOnly rows={4} value={data.messageBase58} aria-label="squads message" />
      </label>
      <label className="block">
        Unsigned transaction (base58)
        <textarea readOnly rows={3} value={data.transactionBase58} aria-label="squads transaction" />
      </label>
      <details>
        <summary>Instructions ({data.instructions.length})</summary>
        <pre>{JSON.stringify(data.instructions, null, 2)}</pre>
      </details>
    </div>
  );
}
