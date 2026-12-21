import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ContentMenu } from '../components/ContentMenu';
import { Icon } from '../components/Icon';
import { PostCard } from '../components/PostCard';
import { Sheet } from '../components/Sheet';
import { ApiError } from '../lib/api';
import { getGroup, getGroupPosts, type Group } from '../lib/community';
import { createPost, follow, IMAGE_MAX_BYTES, IMAGE_TYPES, POLL_OPTION_MAX, POLL_OPTIONS_MAX, POST_MAX, uploadImage, type Post } from '../lib/feed';

type Tab = 'all' | 'videos' | 'polls' | 'posts';
const TABS: [Tab, string][] = [['all', 'All'], ['videos', 'Videos'], ['polls', 'Polls'], ['posts', 'Posts']];
type Photo = { preview: string; imageId: string | null; uploading: boolean };

/**
 * One channel (PK's drawing, 19 Dec 2026): name and followers, the All, Videos, Polls and Posts
 * tabs, and for the owner a post bar pinned under the list: the paperclip attaches a photo or a
 * poll, the box writes to followers, and the up arrow posts. Videos and audio come later.
 */
export function ChannelPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [channel, setChannel] = useState<Group | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [tab, setTab] = useState<Tab>('all');
  const [posts, setPosts] = useState<Post[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [postsState, setPostsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [followBusy, setFollowBusy] = useState(false);
  const [menu, setMenu] = useState(false);

  const load = useCallback(async () => {
    try {
      const g = await getGroup(id);
      if (g.kind !== 'channel') { navigate(`/groups/${encodeURIComponent(g.id)}`, { replace: true }); return; }
      setChannel(g); setState('ready');
    } catch (err) { setState(err instanceof ApiError && err.status === 404 ? 'missing' : 'error'); }
  }, [id, navigate]);
  const loadPosts = useCallback(async (from: string | null) => {
    try {
      const page = await getGroupPosts(id, from);
      setPosts((prev) => (from ? [...prev, ...page.items] : page.items));
      setCursor(page.nextCursor); setPostsState('ready');
    } catch { setPostsState('error'); }
  }, [id]);
  useEffect(() => { void load(); void loadPosts(null); }, [load, loadPosts]);

  const top = (title: string) => (
    <header className="topbar">
      <button type="button" className="icon-btn" aria-label="Back" onClick={() => navigate(-1)}><Icon name="back" /></button>
      <h1 className="topbar-title">{title}</h1>
      {channel && channel.myRole !== 'admin'
        ? <button type="button" className="icon-btn" aria-label="Channel options" onClick={() => setMenu(true)}><Icon name="more" /></button>
        : <span style={{ width: 44 }} />}
    </header>
  );

  if (state === 'loading') return <>{top('Channel')}<p className="feed-foot" role="status">Loading…</p></>;
  if (state !== 'ready' || !channel) {
    return (<>{top('Channel')}<section className="empty">
      <h1>{state === 'missing' ? 'Channel not available' : 'Didn’t load'}</h1>
      {state === 'error' && <button type="button" className="btn secondary" style={{ maxWidth: 200 }} onClick={load}>Try again</button>}
    </section></>);
  }

  const owner = channel.myRole === 'admin';

  async function toggleFollow() {
    if (followBusy) return;
    setFollowBusy(true);
    const before = channel!;
    const on = !before.following;
    setChannel({ ...before, following: on, followerCount: Math.max(0, (before.followerCount ?? 0) + (on ? 1 : -1)) });
    try {
      const r = await follow('group', before.id, on);
      setChannel((c) => (c ? { ...c, following: r.following, followerCount: r.followerCount } : c));
    } catch { setChannel(before); } finally { setFollowBusy(false); }
  }

  const shown = tab === 'videos' ? [] : tab === 'polls' ? posts.filter((p) => p.poll) : tab === 'posts' ? posts.filter((p) => !p.poll) : posts;
  return (
    <div className="post-page channel-page">
      {top(channel.name)}
      <section className="group-head channel-head">
        <span className="group-icon large" aria-hidden="true">{channel.name.trim()[0]?.toUpperCase()}</span>
        <h2>{channel.name}</h2>
        <p className="post-meta">{channel.followerCount ?? 0} follower{channel.followerCount === 1 ? '' : 's'}</p>
        {channel.description && <p className="group-desc">{channel.description}</p>}
        {!owner && (
          <button type="button" className={`btn small-btn${channel.following ? ' secondary' : ''}`} disabled={followBusy} onClick={() => void toggleFollow()}>
            {channel.following ? 'Following' : 'Follow'}
          </button>
        )}
      </section>

      <div className="tabs" role="tablist">
        {TABS.map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>

      <div className="channel-feed">
        {tab === 'videos' && <p className="feed-foot">No videos yet.</p>}
        {tab !== 'videos' && (postsState === 'loading'
          ? <p className="feed-foot" role="status">Loading…</p>
          : postsState === 'error'
            ? <p className="feed-foot" role="alert">Posts didn’t load. <button type="button" className="linkish" onClick={() => loadPosts(null)}>Try again</button></p>
            : shown.length === 0
              ? <p className="feed-foot">{tab === 'polls' ? 'No polls yet.' : 'No posts yet.'}</p>
              : <div className="feed">
                  {shown.map((p) => (
                    <PostCard key={p.id} post={{ ...p, group: null, announcement: false }}
                      onChange={(n) => setPosts((l) => l.map((x) => (x.id === n.id ? n : x)))}
                      onRemoved={(rid) => setPosts((l) => l.filter((x) => x.id !== rid))}
                      onBlocked={(aid) => setPosts((l) => l.filter((x) => x.author.id !== aid))} />
                  ))}
                  {cursor && <button type="button" className="linkish comments-more" onClick={() => loadPosts(cursor)}>Show more</button>}
                </div>)}
      </div>

      {owner && <PostBar channelId={channel.id} onPosted={(p) => { setPosts((l) => [p, ...l]); setTab('all'); }} />}

      {menu && (
        <ContentMenu kind="group" targetId={channel.id} author={{ id: null, name: channel.name, photoUrl: null, badges: [] }}
          isOwn={false} canDelete={false} onDelete={async () => {}} onBlocked={() => {}} onClose={() => setMenu(false)} />
      )}
    </div>
  );
}

/**
 * The owner's bar under the posts (design agreed 19 Dec): the paperclip attaches a photo or a
 * poll (the box then holds the question and 2 to 4 answers appear above it); videos and audio
 * join it later. Write to followers, and post with the up arrow.
 */
function PostBar({ channelId, onPosted }: { channelId: string; onPosted: (p: Post) => void }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [answers, setAnswers] = useState<string[] | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const trimmed = text.trim();
  const filled = answers?.map((a) => a.trim()).filter(Boolean) ?? [];
  const pollReady = !answers || (trimmed.length > 0 && filled.length >= 2
    && new Set(filled.map((a) => a.toLowerCase())).size === filled.length);
  const canPost = (trimmed.length > 0 || !!photo?.imageId) && trimmed.length <= POST_MAX && pollReady && !posting && !photo?.uploading;

  async function pick(f: File | undefined) {
    if (!f) return;
    if (f.size > IMAGE_MAX_BYTES) { setError('That photo is too big. Pick one under 8 MB.'); return; }
    setError(null);
    const next: Photo = { preview: URL.createObjectURL(f), imageId: null, uploading: true };
    setPhoto(next);
    try {
      const up = await uploadImage(f);
      setPhoto((cur) => (cur?.preview === next.preview ? { ...cur, imageId: up.imageId, uploading: false } : cur));
    } catch (err) {
      setPhoto(null);
      setError(err instanceof ApiError ? err.message : 'The photo didn’t upload. Try again.');
    }
  }

  async function post() {
    if (!canPost) return;
    setPosting(true); setError(null);
    try {
      const p = await createPost({ body: trimmed, groupId: channelId,
        ...(answers ? { poll: { options: filled } } : photo?.imageId ? { imageId: photo.imageId } : {}) });
      setText(''); setPhoto(null); setAnswers(null);
      onPosted(p);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'It didn’t post. Try again.');
    } finally { setPosting(false); }
  }

  const setAnswer = (i: number, v: string) => setAnswers((l) => l && l.map((a, j) => (j === i ? v : a)));

  return (
    <div className="channel-bar">
      {answers && (
        <div className="poll-edit">
          <div className="poll-edit-head">
            <strong>Poll</strong>
            <button type="button" className="icon-btn small" aria-label="Remove the poll" onClick={() => setAnswers(null)}><Icon name="close" size={16} /></button>
          </div>
          {answers.map((a, i) => (
            <div key={i} className="poll-edit-row">
              <input className="input" aria-label={`Answer ${i + 1}`} placeholder={`Answer ${i + 1}`} maxLength={POLL_OPTION_MAX}
                value={a} onChange={(e) => setAnswer(i, e.target.value)} />
              {answers.length > 2 && (
                <button type="button" className="icon-btn small" aria-label={`Remove answer ${i + 1}`}
                  onClick={() => setAnswers((l) => l && l.filter((_, j) => j !== i))}><Icon name="close" size={16} /></button>
              )}
            </div>
          ))}
          {answers.length < POLL_OPTIONS_MAX && (
            <button type="button" className="linkish" onClick={() => setAnswers((l) => l && [...l, ''])}>Add an answer</button>
          )}
        </div>
      )}
      {photo && (
        <div className="channel-bar-photo">
          <img src={photo.preview} alt="" />
          <button type="button" className="icon-btn small" aria-label="Remove photo" onClick={() => setPhoto(null)}><Icon name="close" size={16} /></button>
        </div>
      )}
      {error && <p className="error channel-bar-error" role="alert">{error}</p>}
      <div className="channel-bar-row">
        {!answers && <>
          <button type="button" className="icon-btn" aria-label="Attach" onClick={() => setAttaching(true)}><Icon name="clip" /></button>
          <input ref={file} type="file" accept={IMAGE_TYPES} hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        </>}
        <label htmlFor="channel-text" className="visually-hidden">{answers ? 'Your question' : 'Write to your followers'}</label>
        <textarea id="channel-text" className="input channel-input" rows={1} maxLength={POST_MAX}
          placeholder={answers ? 'Ask a question' : 'Write to your followers'}
          value={text} onChange={(e) => setText(e.target.value)} />
        <button type="button" className="channel-send" aria-label="Post" disabled={!canPost} onClick={() => void post()}><Icon name="arrowUp" size={20} /></button>
      </div>
      {attaching && (
        <Sheet title="Attach" menu onClose={() => setAttaching(false)}>
          <div className="sheet-actions">
          <button type="button" className="sheet-row" onClick={() => { setAttaching(false); file.current?.click(); }}>Photo</button>
          <button type="button" className="sheet-row" onClick={() => { setAttaching(false); setPhoto(null); setAnswers(['', '']); }}>Poll</button>
          <button type="button" className="sheet-row muted" onClick={() => setAttaching(false)}>Cancel</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
