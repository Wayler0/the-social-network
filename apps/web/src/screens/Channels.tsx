import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { ApiError } from '../lib/api';
import { CHANNEL_ABOUT_MAX, CHANNEL_NAME_MAX, channelHref, createChannel, getChannels, type ChannelList } from '../lib/channels';
import type { Group } from '../lib/community';
import { follow } from '../lib/feed';

const followers = (n: number | null) => `${n ?? 0} follower${n === 1 ? '' : 's'}`;

/**
 * Channels tab (PK's list, 19 Dec 2026; first part agreed 21 Dec): your own channel, or a way to
 * start one, then the campus's channels to open and follow, most followed first.
 */
export function Channels() {
  const [list, setList] = useState<ChannelList | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null); // a follow request is in flight for this channel
  const [q, setQ] = useState('');
  const term = q.trim();
  const searching = term.length >= 2;

  const load = useCallback(async (find?: string) => {
    try { setList(await getChannels(find)); setState('ready'); } catch { setState('error'); }
  }, []);
  // Results as you type, after a short pause; under 2 characters shows every channel.
  useEffect(() => {
    const timer = setTimeout(() => { void load(searching ? term : undefined); }, searching ? 250 : 0);
    return () => clearTimeout(timer);
  }, [term, searching, load]);

  async function toggle(c: Group) {
    if (busyId) return;
    setBusyId(c.id);
    const on = !c.following;
    const swap = (g: Group) => setList((l) => (l ? { ...l, items: l.items.map((x) => (x.id === g.id ? g : x)) } : l));
    swap({ ...c, following: on, followerCount: Math.max(0, (c.followerCount ?? 0) + (on ? 1 : -1)) });
    try {
      const r = await follow('group', c.id, on);
      swap({ ...c, following: r.following, followerCount: r.followerCount });
    } catch { swap(c); } finally { setBusyId(null); }
  }

  return (
    <>
      <header className="topbar"><h1 className="topbar-title">Channels</h1></header>
      <form role="search" className="channel-search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="channel-q" className="visually-hidden">Search channels</label>
        <Icon name="discover" size={18} aria-hidden="true" />
        <input id="channel-q" type="search" enterKeyHint="search" autoComplete="off" maxLength={80}
          placeholder="Search channels" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button type="button" className="icon-btn search-clear" aria-label="Clear search" onClick={() => setQ('')}><Icon name="close" size={18} /></button>}
      </form>
      {state === 'loading' && <p className="feed-foot" role="status">Loading…</p>}
      {state === 'error' && <p className="feed-foot" role="alert">Channels didn’t load. <button type="button" className="linkish" onClick={() => load(searching ? term : undefined)}>Try again</button></p>}
      {state === 'ready' && list && (
        <>
          {!searching && <section className="channel-mine">
            {list.mine
              ? <Link to={channelHref(list.mine.id)} className="channel-row">
                  <span className="group-icon" aria-hidden="true">{list.mine.name.trim()[0]?.toUpperCase()}</span>
                  <span className="channel-row-text"><strong>{list.mine.name}</strong><span className="muted">Your channel · {followers(list.mine.followerCount)}</span></span>
                </Link>
              : <button type="button" className="btn" onClick={() => setCreating(true)}>Start your channel</button>}
          </section>}
          {list.items.length === 0
            ? <p className="feed-foot">{searching ? `No channels match “${term}”.` : 'No channels yet.'}</p>
            : <ul className="channel-list">
                {list.items.map((c) => (
                  <li key={c.id} className="channel-row">
                    <Link to={channelHref(c.id)} className="channel-row-link">
                      <span className="group-icon" aria-hidden="true">{c.name.trim()[0]?.toUpperCase()}</span>
                      <span className="channel-row-text"><strong>{c.name}</strong><span className="muted">{followers(c.followerCount)}</span></span>
                    </Link>
                    <button type="button" className={`btn small-btn${c.following ? ' secondary' : ''}`} disabled={busyId === c.id}
                      aria-label={`${c.following ? 'Unfollow' : 'Follow'} ${c.name}`} onClick={() => void toggle(c)}>
                      {c.following ? 'Following' : 'Follow'}
                    </button>
                  </li>
                ))}
              </ul>}
        </>
      )}
      {creating && <NewChannelSheet onClose={() => setCreating(false)} />}
    </>
  );
}

/** Name and an optional line about the channel. One channel per member. */
function NewChannelSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = name.trim().length > 0 && name.trim().length <= CHANNEL_NAME_MAX;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setError(null);
    try {
      const c = await createChannel({ name: name.trim(), ...(about.trim() ? { description: about.trim() } : {}) });
      navigate(channelHref(c.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The channel wasn’t made. Try again.');
      setBusy(false);
    }
  }

  return (
    <Sheet title="Start your channel" onClose={onClose}>
      <form className="sheet-form" onSubmit={submit}>
        <label className="field"><span>Name</span>
          <input className="input" maxLength={CHANNEL_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field"><span>About (optional)</span>
          <textarea className="input textarea" rows={2} maxLength={CHANNEL_ABOUT_MAX} value={about} onChange={(e) => setAbout(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={!ok || busy}>{busy ? 'Making…' : 'Make channel'}</button>
      </form>
    </Sheet>
  );
}
