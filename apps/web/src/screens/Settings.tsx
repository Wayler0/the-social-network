import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { FeedbackSheet } from '../components/FeedbackPrompt';
import { InstallHelp } from '../components/InstallHelp';
import { ApiError, deleteMe } from '../lib/api';
import { isModerator } from '../lib/admin';
import { useAuth } from '../lib/auth';
import { promptInstall, useInstallState } from '../lib/install';
import { forgetLastEmail } from '../lib/last-email';
import { APP_NAME } from '../config';
import { setTheme, useTheme, type ThemeChoice } from '../lib/theme';

/** Settings and account: log out and delete account (CLAUDE.md sections 4.1 and 10). */
export function Settings() {
  const { me, signOut, setMe } = useAuth();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const install = useInstallState();
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [exporting, setExporting] = useState<'idle' | 'busy' | 'done' | string>('idle');

  /** Data Protection Act: a copy of everything we hold about the member, as a JSON file. */
  async function downloadMyData() {
    setExporting('busy');
    try {
      const res = await fetch('/api/me/export', { credentials: 'same-origin' });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { message?: string } | null;
        setExporting(body?.message ?? 'Couldn’t download your data. Try again.');
        return;
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'my-data.json';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setExporting('done');
    } catch {
      setExporting('Couldn’t download your data. Check your connection.');
    }
  }

  async function onDelete() {
    setBusy(true);
    setError(null);
    try {
      await deleteMe();
      forgetLastEmail();
      await signOut().catch(() => undefined);
      setMe(null);
      navigate('/welcome', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t delete your account. Try again.');
      setBusy(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/profile" className="icon-btn" aria-label="Back to profile"><Icon name="back" /></Link>
        <h1 className="topbar-title">Settings</h1>
        <span style={{ width: 44 }} />
      </header>
      <div className="screen settings">
        <Link to="/emergency" className="settings-row emergency-row">Emergency help</Link>

        <h2 className="settings-label">Account</h2>
        <p className="settings-email">{me?.email}</p>
        <Link to="/profile/edit" className="settings-row">Edit profile</Link>
        {me?.memberType !== 'staff' && (
          <Link to="/settings/personal-email" className="settings-row">{me?.personalEmail ? 'Personal email for after graduating ✓' : 'Keep access after graduating'}</Link>
        )}
        {isModerator(me) && <Link to="/admin" className="settings-row">{me?.isAdmin ? 'Admin' : 'Moderation'}</Link>}

        <h2 className="settings-label">App</h2>
        <Link to="/settings/notifications" className="settings-row">Notifications</Link>
        <Appearance />
        {install === 'available' && (
          <button className="settings-row" onClick={() => void promptInstall()}>Install {APP_NAME} on this device</button>
        )}
        {(install === 'ios' || install === 'android-menu' || install === 'in-app') && (
          <>
            <button className="settings-row" onClick={() => setShowIosHelp((v) => !v)} aria-expanded={showIosHelp}>
              {install === 'in-app' ? `Open ${APP_NAME} in your browser` : `Add ${APP_NAME} to your home screen`}
            </button>
            {showIosHelp && <p className="muted install-help"><InstallHelp state={install} /></p>}
          </>
        )}

        <h2 className="settings-label">Privacy and safety</h2>
        <Link to="/settings/blocked" className="settings-row">Blocked members</Link>
        <button className="settings-row" onClick={() => void downloadMyData()} disabled={exporting === 'busy'}>
          {exporting === 'busy' ? 'Preparing your data…' : 'Download my data'}
        </button>
        {exporting === 'done' && <p className="muted install-help" role="status">Downloaded: a file with everything {APP_NAME} holds about you.</p>}
        {exporting !== 'idle' && exporting !== 'busy' && exporting !== 'done' && <p className="error install-help" role="alert">{exporting}</p>}
        <Link to="/privacy" className="settings-row">Privacy policy</Link>

        <h2 className="settings-label">Help</h2>
        <Link to="/help" className="settings-row">Help</Link>
        <button className="settings-row" onClick={() => setFeedbackOpen(true)}>Send feedback</button>
        {feedbackOpen && <FeedbackSheet onDone={() => setFeedbackOpen(false)} onLater={() => setFeedbackOpen(false)} />}
        <Link to="/terms" className="settings-row">Terms and community guidelines</Link>

        <button className="settings-row settings-logout" onClick={() => void signOut().then(() => navigate('/welcome', { replace: true }))}>Log out</button>

        <div className="danger-zone">
          <h2>Delete account</h2>
          <p className="muted">Deletes your profile and logs you out everywhere. Your posts stay, shown as “Deleted member”. This can’t be undone.</p>
          {!confirming ? (
            <button className="btn danger" onClick={() => setConfirming(true)}>Delete my account</button>
          ) : (
            <div className="field">
              <label htmlFor="confirm">Type DELETE to confirm</label>
              <input id="confirm" className="input" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} />
              {error && <span className="error" role="alert">{error}</span>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn secondary" onClick={() => { setConfirming(false); setTyped(''); }} disabled={busy}>Cancel</button>
                <button className="btn danger" onClick={onDelete} disabled={typed !== 'DELETE' || busy}>{busy ? 'Deleting…' : 'Delete forever'}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' },
];

/** Dark (the default), light, or follow the phone (remembered on this phone). */
function Appearance() {
  const theme = useTheme();
  return (
    <div className="settings-appearance">
      <span id="appearance-label">Appearance</span>
      <div className="segmented" role="radiogroup" aria-labelledby="appearance-label">
        {THEMES.map((t) => (
          <button key={t.value} type="button" role="radio" aria-checked={theme === t.value}
            className={theme === t.value ? 'active' : ''} onClick={() => setTheme(t.value)}>{t.label}</button>
        ))}
      </div>
    </div>
  );
}
