import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { PublicKey, Transaction } from '@solana/web3.js';
import { useCallback, useEffect, useState } from 'react';
import { attachSignature, loadCaseRecords, recordRuling, type CaseRecords } from '../lib/backend';
import { loadChainCase, loadTimeline, summaryFromChain, type AdminInfo, type ChainCase, type TimelineEntry } from '../lib/chain';
import { useDeps, useNow } from '../lib/deps';
import { isZero, isoTime, short, toHex, usd } from '../lib/format';
import { exportForSquads, planRuling, OFFLINE_BLOCKHASH } from '../lib/ruling';
import { rulingDeadlineFromDisputedAt, type CaseSummary } from '../lib/sla';
import { EvidencePanel, hasMismatch, summarize, type EvidenceResult } from './EvidencePanel';
import { RulingPanel, type RulingActions } from './RulingPanel';
import { AutoRefundWarning, SlaBadge } from './SlaBadge';

export function CaseDetail({ fromQueue, admin, onBack }: { fromQueue: CaseSummary; admin: AdminInfo | null; onBack: () => void }) {
  const { client, supabase, env } = useDeps();
  const { connection } = useConnection();
  const wallet = useWallet();
  const now = useNow(15_000);
  const escrowKey = new PublicKey(fromQueue.escrow);
  const [chain, setChain] = useState<ChainCase | null>(null);
  const [records, setRecords] = useState<CaseRecords | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<EvidenceResult | null>(null);

  const load = useCallback(async () => {
    const errs: string[] = [];
    const ids = client.ids;
    await Promise.all([
      loadChainCase(connection, ids, escrowKey).then(setChain, (e: Error) => errs.push(`chain: ${e.message}`)),
      supabase ? loadCaseRecords(supabase, fromQueue.escrow).then(setRecords, (e: Error) => errs.push(`supabase: ${e.message}`)) : Promise.resolve(),
      loadTimeline(connection, ids, escrowKey).then(setTimeline, (e: Error) => errs.push(`timeline: ${e.message}`)),
    ]);
    setErrors(errs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, connection, supabase, fromQueue.escrow]);

  useEffect(() => {
    void load();
  }, [load]);

  // On-chain values are authoritative; the mirror fills in only what the chain no longer has.
  const c: CaseSummary = chain?.case ? { ...summaryFromChain(chain.case, chain.escrow), orderUuid: fromQueue.orderUuid } : fromQueue;
  const derivedDeadline = c.disputedAt !== null ? rulingDeadlineFromDisputedAt(c.disputedAt) : null;
  const deliverable = chain?.escrow && !isZero(chain.escrow.deliverableHash) ? toHex(chain.escrow.deliverableHash) : null;
  const configMediator = admin?.config?.mediator.toBase58() ?? null;

  const actions: RulingActions = {
    record: async (r) => (supabase ? recordRuling(supabase, r) : { ok: false, missingTable: false, message: 'not signed in to Supabase' }),
    attachSignature: async (id, sig) => {
      if (supabase) await attachSignature(supabase, id, sig);
    },
    signDirect: async (refundCustomer) => {
      if (!wallet.publicKey) throw new Error('wallet not connected');
      const plan = await planRuling(client, { mediator: wallet.publicKey, escrow: escrowKey, refundCustomer });
      const tx = new Transaction().add(...plan.instructions);
      const sig = await wallet.sendTransaction(tx, connection, { preflightCommitment: 'confirmed' });
      const latest = await connection.getLatestBlockhash('confirmed');
      const res = await connection.confirmTransaction({ signature: sig, ...latest }, 'confirmed');
      if (res.value.err) throw new Error(`transaction failed: ${JSON.stringify(res.value.err)}`);
      void load();
      return sig;
    },
    exportSquads: async (refundCustomer) => {
      if (!admin?.config) throw new Error('dispute config not loaded');
      const vault = admin.config.mediator;
      const plan = await planRuling(client, { mediator: vault, escrow: escrowKey, refundCustomer });
      const blockhash = await connection.getLatestBlockhash().then((b) => b.blockhash, () => OFFLINE_BLOCKHASH);
      return exportForSquads(plan.instructions, vault, blockhash);
    },
  };

  const name = (wallet: string, side: 'customer' | 'assistant') => {
    const n = records?.[side]?.displayName;
    return n ? `${n} (${wallet})` : wallet;
  };

  return (
    <section>
      <button className="link" onClick={onBack}>← queue</button>
      <h2>Case {short(c.escrow)}</h2>
      {errors.map((e) => <p key={e} className="error">{e}</p>)}
      <div className="grid">
        <div>
          <p><SlaBadge c={c} now={now} /></p>
          <AutoRefundWarning c={c} now={now} />
          <dl>
            <dt>Escrow</dt><dd><code>{c.escrow}</code></dd>
            <dt>Status</dt><dd>{chain?.escrow?.status ?? (chain ? 'closed' : 'loading…')}</dd>
            <dt>Amount</dt><dd>{usd(c.amountBase)}</dd>
            <dt>Bond</dt><dd>{usd(c.bondBase)} (opened by {c.opener === c.customer ? 'customer' : c.opener === c.assistant ? 'assistant' : short(c.opener)})</dd>
            <dt>Customer</dt><dd><code>{name(c.customer, 'customer')}</code></dd>
            <dt>Assistant</dt><dd><code>{name(c.assistant, 'assistant')}</code></dd>
            <dt>Disputed at</dt><dd>{c.disputedAt ? isoTime(c.disputedAt) : 'unknown'}</dd>
            <dt>Evidence deadline</dt><dd>{isoTime(c.evidenceDeadline)}</dd>
            <dt>Ruling deadline</dt>
            <dd>
              {isoTime(c.rulingDeadline)}
              {derivedDeadline !== null && derivedDeadline !== c.rulingDeadline && (
                <span className="warn"> (escrow disputed_at + window gives {isoTime(derivedDeadline)}; check the mirror)</span>
              )}
            </dd>
            <dt>Cluster</dt><dd>{env.cluster.cluster}</dd>
          </dl>
          {!chain?.case && chain && <p className="warn">No open Case account on-chain for this escrow (already ruled or expired).</p>}
        </div>
        <div>
          <h3>Timeline</h3>
          {timeline === null ? (
            <p className="muted">loading…</p>
          ) : (
            <ol className="timeline">
              {timeline.map((t, i) => (
                <li key={`${t.signature}-${i}`} title={t.detail}>
                  {t.at ? isoTime(t.at) : '?'} — {t.program}.{t.name} <code>{short(t.signature)}</code>
                </li>
              ))}
              {timeline.length === 0 && <li className="muted">no events found</li>}
            </ol>
          )}
        </div>
      </div>

      <EvidencePanel
        sb={supabase}
        files={records?.evidence ?? []}
        onChain={{ customer: c.customerEvidence, assistant: c.assistantEvidence, deliverable }}
        result={evidence}
        onResult={setEvidence}
      />

      <section>
        <h3>Chat transcript</h3>
        {!records ? (
          <p className="muted">Not available (sign in to Supabase as a mediator).</p>
        ) : records.chat === null ? (
          <p className="muted">Not readable with this account: {records.chatError}</p>
        ) : records.chat.length === 0 ? (
          <p className="muted">No messages.</p>
        ) : (
          <ol className="chat">
            {records.chat.map((m) => (
              <li key={m.id} className={m.side}>
                <span className="muted">{m.createdAt} {m.side}:</span> {m.body}
              </li>
            ))}
          </ol>
        )}
      </section>

      <RulingPanel
        c={c}
        escrowStatus={chain?.escrow?.status ?? null}
        configMediator={configMediator}
        mediatorIsOnCurve={admin?.mediatorIsOnCurve ?? null}
        connectedWallet={wallet.publicKey?.toBase58() ?? null}
        now={now}
        evidenceMismatch={hasMismatch(evidence) || (evidence === null && (records?.evidence.length ?? 0) > 0)}
        evidenceCheck={summarize(evidence)}
        actions={actions}
      />
    </section>
  );
}
