import { duration, isoTime } from '../lib/format';
import { sla, type CaseSummary } from '../lib/sla';

export function SlaBadge({ c, now }: { c: CaseSummary; now: number }) {
  const s = sla(c, now);
  switch (s.phase) {
    case 'evidence':
      return <span className="badge wait" title={`Evidence deadline ${isoTime(c.evidenceDeadline)}`}>evidence open {duration(s.evidenceIn)}</span>;
    case 'urgent':
      return <span className="badge urgent" title={`Ruling deadline ${isoTime(c.rulingDeadline)}`}>rule within {duration(s.rulingIn)}</span>;
    case 'ready':
      return <span className="badge ready" title={`Ruling deadline ${isoTime(c.rulingDeadline)}`}>rule within {duration(s.rulingIn)}</span>;
    case 'elapsed':
      return <span className="badge elapsed">ruling window elapsed {duration(s.rulingIn)} ago</span>;
  }
}

export function AutoRefundWarning({ c, now }: { c: CaseSummary; now: number }) {
  const elapsed = now >= c.rulingDeadline;
  return (
    <p className={elapsed ? 'warn strong' : 'warn'} role="note">
      {elapsed
        ? `Not ruled by ${isoTime(c.rulingDeadline)}: no ruling is possible; anyone can crank expire_dispute and the customer is refunded.`
        : `Auto-refund to customer if not ruled by ${isoTime(c.rulingDeadline)} (in ${duration(c.rulingDeadline - now)}).`}
    </p>
  );
}
