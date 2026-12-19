import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { getBlocked, unblockUser, type BlockedMember } from '../lib/feed';

/** Settings → Blocked members: who you blocked, and Unblock (PK's change list, 19 Dec 2026). */
export function BlockedMembers() {
  const [rows, setRows] = useState<BlockedMember[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getBlocked().then((r) => setRows(r.items)).catch(() => setError('Couldn’t load your blocked list. Check your connection.'));
  }, []);

  async function unblock(m: BlockedMember) {
    setBusy(m.id); setError(null);
    try {
      await unblockUser(m.id);
      setRows((cur) => cur?.filter((r) => r.id !== m.id) ?? null);
    } catch { setError('Couldn’t unblock. Try again.'); }
    finally { setBusy(null); }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/settings/privacy" className="icon-btn" aria-label="Back to privacy and safety"><Icon name="back" /></Link>
        <h1 className="topbar-title">Blocked members</h1>
        <span style={{ width: 44 }} />
      </header>
      {rows === null && !error && <p className="feed-foot" role="status">Loading…</p>}
      {rows?.length === 0 && (
        <section className="empty" style={{ minHeight: 'auto', paddingTop: 24 }}>
          <p>You haven’t blocked anyone.</p>
        </section>
      )}
      <ul className="people-list">
        {rows?.map((m) => (
          <li key={m.id} className="person-row">
            <span className="person-main"><Avatar name={m.name} photoUrl={m.photoUrl} /><span><strong>{m.name ?? 'Member'}</strong></span></span>
            <button type="button" className="btn secondary small-btn" disabled={busy === m.id} onClick={() => void unblock(m)}>
              {busy === m.id ? 'Unblocking…' : 'Unblock'}
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="error feed-foot" role="alert">{error}</p>}
    </>
  );
}
