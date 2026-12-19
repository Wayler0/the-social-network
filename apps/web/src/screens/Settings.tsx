import { useState, type ReactNode } from 'react';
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

/*
 * Settings (CLAUDE.md sections 4.1 and 10). A short list; each row opens its own page
 * (team, 19 Dec 2026), so no page holds more than a handful of options.
 *   /settings             Emergency help, Account, Notifications, Appearance, Privacy and safety, Help and feedback
 *   /settings/account     Edit profile, Keep access after graduating, Log out, Delete account
 *   /settings/appearance  Dark, Light, Same as phone
 *   /settings/privacy     Blocked members, Download my data, Privacy policy
 *   /settings/help        Questions and answers, Send feedback, install, Terms
 */

function SettingsTop({ title, back = '/settings', backLabel = 'Back to settings' }: { title: string; back?: string; backLabel?: string }) {
  return (
    <header className="topbar">
      <Link to={back} className="icon-btn" aria-label={backLabel}><Icon name="back" /></Link>
      <h1 className="topbar-title">{title}</h1>
      <span style={{ width: 44 }} />
    </header>
  );
}

/** A row that opens another page: its name, an optional current value, and an arrow. */
function NavRow({ to, children, value, className = '' }: { to: string; children: ReactNode; value?: string; className?: string }) {
  return (
    <Link to={to} className={`settings-row settings-nav ${className}`}>
      <span className="settings-nav-name">{children}</span>
      {value && <span className="settings-nav-value">{value}</span>}
      <Icon name="forward" className="settings-nav-arrow" />
    </Link>
  );
}

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Same as phone' },
];

export function Settings() {
  const { me } = useAuth();
  const theme = useTheme();
  return (
    <>
      <SettingsTop title="Settings" back="/profile" backLabel="Back to profile" />
      <div className="screen settings">
        <NavRow to="/emergency" className="emergency-row">Emergency help</NavRow>
        <NavRow to="/settings/account">Account</NavRow>
        <NavRow to="/settings/notifications">Notifications</NavRow>
        <NavRow to="/settings/appearance" value={THEMES.find((t) => t.value === theme)?.label}>Appearance</NavRow>
        <NavRow to="/settings/privacy">Privacy and safety</NavRow>
        <NavRow to="/settings/help">Help and feedback</NavRow>
        {isModerator(me) && <NavRow to="/admin">{me?.isAdmin ? 'Admin' : 'Moderation'}</NavRow>}
      </div>
    </>
  );
}

/** Account: who you're signed in as, your profile, after graduating, log out and delete. */
export function AccountSettings() {
  const { me, signOut, setMe } = useAuth();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      <SettingsTop title="Account" />
      <div className="screen settings">
        <p className="settings-email">{me?.email}</p>
        <NavRow to="/profile/edit">Edit profile</NavRow>
        {me?.memberType !== 'staff' && (
          <NavRow to="/settings/personal-email" value={me?.personalEmail ? 'On' : undefined}>Keep access after graduating</NavRow>
        )}
        <button className="settings-row" onClick={() => void signOut().then(() => navigate('/welcome', { replace: true }))}>Log out</button>

        <div className="danger-zone">
          <h2>Delete account</h2>
          <p className="muted">Deletes your profile, photos and personal details, and logs you out everywhere. The text of your posts stays, shown as “Deleted member”. This can’t be undone.</p>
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

/** Dark (the default), light, or follow the phone (remembered on this phone). */
export function AppearanceSettings() {
  const theme = useTheme();
  return (
    <>
      <SettingsTop title="Appearance" />
      <div className="screen settings" role="radiogroup" aria-label="Appearance">
        {THEMES.map((t) => (
          <button key={t.value} type="button" role="radio" aria-checked={theme === t.value}
            className="settings-row settings-nav" onClick={() => setTheme(t.value)}>
            <span className="settings-nav-name">{t.label}</span>
            {theme === t.value && <Icon name="check" className="settings-check" />}
          </button>
        ))}
      </div>
    </>
  );
}

/** Privacy and safety: who you blocked, your data, and the policy. */
export function PrivacySettings() {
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

  return (
    <>
      <SettingsTop title="Privacy and safety" />
      <div className="screen settings">
        <NavRow to="/settings/blocked">Blocked members</NavRow>
        <button className="settings-row" onClick={() => void downloadMyData()} disabled={exporting === 'busy'}>
          {exporting === 'busy' ? 'Preparing your data…' : 'Download my data'}
        </button>
        {exporting === 'done' && <p className="muted install-help" role="status">Downloaded: a file with everything {APP_NAME} holds about you.</p>}
        {exporting !== 'idle' && exporting !== 'busy' && exporting !== 'done' && <p className="error install-help" role="alert">{exporting}</p>}
        <NavRow to="/privacy">Privacy policy</NavRow>
      </div>
    </>
  );
}

/** Help and feedback: questions and answers, feedback, installing the app, the rules. */
export function HelpSettings() {
  const install = useInstallState();
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  return (
    <>
      <SettingsTop title="Help and feedback" />
      <div className="screen settings">
        <NavRow to="/help">Questions and answers</NavRow>
        <button className="settings-row" onClick={() => setFeedbackOpen(true)}>Send feedback</button>
        {feedbackOpen && <FeedbackSheet onDone={() => setFeedbackOpen(false)} onLater={() => setFeedbackOpen(false)} />}
        {install === 'available' && (
          <button className="settings-row" onClick={() => void promptInstall()}>Install {APP_NAME} on this phone</button>
        )}
        {(install === 'ios' || install === 'android-menu' || install === 'in-app') && (
          <>
            <button className="settings-row" onClick={() => setShowInstallHelp((v) => !v)} aria-expanded={showInstallHelp}>
              {install === 'in-app' ? `Open ${APP_NAME} in your browser` : `Add ${APP_NAME} to your home screen`}
            </button>
            {showInstallHelp && <p className="muted install-help"><InstallHelp state={install} /></p>}
          </>
        )}
        <NavRow to="/terms">Terms and community guidelines</NavRow>
      </div>
    </>
  );
}
