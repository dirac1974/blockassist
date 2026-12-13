import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { useState } from 'react';

// Magic link for the pre-provisioned mediator staff account (shouldCreateUser: false). The anon key
// is the only key in the browser; access comes from staff_roles.mediator through RLS.
export function SignIn({ sb, session, isMediator }: { sb: SupabaseClient | null; session: Session | null; isMediator: boolean | null }) {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  if (!sb) return <span className="muted">Supabase not configured (on-chain only)</span>;
  if (session) {
    return (
      <span>
        {session.user.email} {isMediator === false && <span className="error">not a mediator</span>}{' '}
        <button onClick={() => void sb.auth.signOut()}>Sign out</button>
      </span>
    );
  }
  const send = async () => {
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: window.location.origin } });
    setMsg(error ? error.message : 'Check your email for the sign-in link.');
  };
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <input type="email" required placeholder="mediator email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="email" />
      <button type="submit">Send magic link</button>
      {msg && <span className="muted">{msg}</span>}
    </form>
  );
}
