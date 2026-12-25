import type { AdminInfo } from '../lib/chain';

export function AdminPanel({ info, error, rpcUrl, cluster }: { info: AdminInfo | null; error: string | null; rpcUrl: string; cluster: string }) {
  return (
    <section>
      <h2>Admin (read-only)</h2>
      <p className="muted">Cluster {cluster}, RPC {rpcUrl}. Changes go through scripts/ops/build-admin-ix.ts and a Squads proposal, never this console.</p>
      {error && <p className="error">{error}</p>}
      {!info ? (
        <p className="muted">loading…</p>
      ) : (
        <>
          <h3>Dispute config</h3>
          {info.config ? (
            <dl>
              <dt>Admin</dt><dd><code>{info.config.admin.toBase58()}</code></dd>
              <dt>Mediator</dt>
              <dd>
                <code>{info.config.mediator.toBase58()}</code>{' '}
                <span className="muted">{info.mediatorIsOnCurve ? 'single key (on-curve)' : 'PDA / multisig vault (off-curve)'}</span>
              </dd>
              <dt>USDC mint</dt><dd><code>{info.config.usdcMint.toBase58()}</code></dd>
            </dl>
          ) : (
            <p className="warn">Dispute config not initialised on this cluster.</p>
          )}
          <h3>Program upgrade authorities</h3>
          <table>
            <thead><tr><th>Program</th><th>Program id</th><th>Upgrade authority</th></tr></thead>
            <tbody>
              {info.authorities.map((a) => (
                <tr key={a.program}>
                  <td>{a.program}</td>
                  <td><code>{a.programId}</code></td>
                  <td>{a.state === 'upgradeable' ? <code>{a.upgradeAuthority}</code> : a.state === 'immutable' ? 'none (immutable)' : 'not deployed on this cluster'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
