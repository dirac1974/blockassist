import { useState } from 'react';
import { short, usd } from '../lib/format';
import { sortCases, type CaseSummary, type SortDir, type SortKey } from '../lib/sla';
import { SlaBadge } from './SlaBadge';

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'rulingDeadline', label: 'Ruling deadline' },
  { key: 'evidenceDeadline', label: 'Evidence deadline' },
  { key: 'amount', label: 'Amount' },
  { key: 'openedAt', label: 'Opened' },
];

export interface QueueProps {
  cases: CaseSummary[];
  now: number;
  source: string;
  loading: boolean;
  error: string | null;
  onOpen: (escrow: string) => void;
  onRefresh: () => void;
}

export function Queue({ cases, now, source, loading, error, onOpen, onRefresh }: QueueProps) {
  const [sortKey, setSortKey] = useState<SortKey>('rulingDeadline');
  const [dir, setDir] = useState<SortDir>('asc');
  const sorted = sortCases(cases, sortKey, dir);
  const toggle = (k: SortKey) => {
    if (k === sortKey) setDir(dir === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(k);
      setDir(k === 'amount' ? 'desc' : 'asc');
    }
  };
  return (
    <section>
      <header className="row">
        <h2>Open cases ({cases.length})</h2>
        <span className="muted">source: {source}</span>
        <button onClick={onRefresh} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      <table className="queue">
        <thead>
          <tr>
            <th>Escrow</th>
            <th>Status</th>
            {COLUMNS.map((c) => (
              <th key={c.key}>
                <button className="link" aria-label={`sort by ${c.label}`} onClick={() => toggle(c.key)}>
                  {c.label}
                  {sortKey === c.key ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}
                </button>
              </th>
            ))}
            <th>Evidence</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((c) => (
            <tr key={c.escrow} data-testid="queue-row" data-escrow={c.escrow}>
              <td><button className="link" onClick={() => onOpen(c.escrow)}>{short(c.escrow)}</button></td>
              <td><SlaBadge c={c} now={now} /></td>
              <td>{new Date(c.rulingDeadline * 1000).toLocaleString()}</td>
              <td>{new Date(c.evidenceDeadline * 1000).toLocaleString()}</td>
              <td>{usd(c.amountBase)}</td>
              <td>{new Date(c.openedAt * 1000).toLocaleString()}</td>
              <td>{c.customerEvidence ? 'C' : '–'} / {c.assistantEvidence ? 'A' : '–'}</td>
            </tr>
          ))}
          {sorted.length === 0 && !loading && (
            <tr><td colSpan={7} className="muted">No open cases.</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
