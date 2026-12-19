import { useState } from 'react';
import { Link } from 'react-router-dom';
import { acceptTerms, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { APP_SLUG } from '../config';

/**
 * Members who joined before the sign-in checkbox (19 Dec 2026) agree once before anything else.
 * Shown by RequireAuth while Me.termsAcceptedAt is null.
 */
export function AgreeTerms() {
  const { setMe, signOut } = useAuth();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onContinue() {
    setBusy(true); setError(null);
    try { setMe(await acceptTerms()); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Couldn’t save. Check your connection and try again.'); setBusy(false); }
  }

  return (
    <main className="auth">
      <div className="auth-hero">
        <span className="wordmark">{APP_SLUG}<span>.</span></span>
        <h1 className="screen-title">Agree to continue</h1>
      </div>
      <div className="auth-form">
        <label className="check auth-agree">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy policy</Link></span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" className="btn" disabled={!agreed || busy} onClick={() => void onContinue()}>{busy ? 'Saving…' : 'Continue'}</button>
        <button type="button" className="linkish" onClick={() => void signOut()}>Log out</button>
      </div>
    </main>
  );
}
