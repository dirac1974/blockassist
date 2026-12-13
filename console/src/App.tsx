import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import { AdminPanel } from './components/AdminPanel';
import { CaseDetail } from './components/CaseDetail';
import { Queue } from './components/Queue';
import { SignIn } from './components/SignIn';
import { isMediator, listOpenDisputes } from './lib/backend';
import { loadAdminInfo, scanOpenCases, type AdminInfo } from './lib/chain';
import { useDeps, useNow } from './lib/deps';
import type { CaseSummary } from './lib/sla';

type Tab = 'queue' | 'admin';

export function App() {
  const { supabase, connection, client, env } = useDeps();
  const now = useNow();
  const [tab, setTab] = useState<Tab>('queue');
  const [session, setSession] = useState<Session | null>(null);
  const [mediator, setMediator] = useState<boolean | null>(null);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [source, setSource] = useState('none');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<CaseSummary | null>(null);
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !session) {
      setMediator(null);
      return;
    }
    isMediator(supabase, session.user.id).then(setMediator, () => setMediator(false));
  }, [supabase, session]);

  useEffect(() => {
    loadAdminInfo(connection, client.ids).then(setAdmin, (e: Error) => setAdminError(e.message));
  }, [connection, client]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (supabase && session && mediator) {
        try {
          setCases(await listOpenDisputes(supabase));
          setSource('Supabase mirror');
          return;
        } catch (e) {
          setError(`${(e as Error).message}; falling back to on-chain scan`);
        }
      }
      setCases(await scanOpenCases(connection, client.ids));
      setSource('on-chain scan');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [supabase, session, mediator, connection, client]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="app">
      <header className="row top">
        <h1>BlockAssist mediator console</h1>
        <nav className="row">
          <button className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>Cases</button>
          <button className={tab === 'admin' ? 'active' : ''} onClick={() => setTab('admin')}>Admin</button>
        </nav>
        <SignIn sb={supabase} session={session} isMediator={mediator} />
        <WalletMultiButton />
      </header>
      {tab === 'admin' ? (
        <AdminPanel info={admin} error={adminError} rpcUrl={env.cluster.rpcUrl} cluster={env.cluster.cluster} />
      ) : selected ? (
        <CaseDetail key={selected.escrow} fromQueue={selected} admin={admin} onBack={() => setSelected(null)} />
      ) : (
        <Queue
          cases={cases}
          now={now}
          source={source}
          loading={loading}
          error={error}
          onRefresh={() => void refresh()}
          onOpen={(escrow) => setSelected(cases.find((c) => c.escrow === escrow) ?? null)}
        />
      )}
    </div>
  );
}
