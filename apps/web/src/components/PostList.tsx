import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ApiError } from '../lib/api';
import type { Page, Post } from '../lib/feed';
import { freshen, patchPost, removeAuthor, removePost } from '../lib/feed-store';
import { PostCard } from './PostCard';
import { PostGrid } from './PostGrid';

/**
 * Lists kept for Back, by history entry: coming back to a profile shows the same posts (pages
 * already scrolled through included), so the screen can return you to the same spot. Memory only.
 */
const kept = new Map<string, { posts: Post[]; cursor: string | null }>();

/**
 * A list of posts loaded page by page as you scroll (a profile's posts, saved posts).
 * Likes, saves and deletes made here also reach the Home feed. `key` it by what it lists,
 * so switching lists starts fresh.
 */
export function PostList({ load, empty, onSaveChange, layout = 'list', tileHref, startAt, keepAs }: {
  load: (cursor: string | null) => Promise<Page<Post>>;
  empty: ReactNode;
  /** 'grid': small previews, three to a row (the Profile tab); a tap opens `tileHref`. */
  layout?: 'list' | 'grid';
  /** Grid only: where a tile opens. Default: the post itself. */
  tileHref?: (p: Post) => string;
  /** List only: scroll to this post once it has loaded, loading more pages until it appears. */
  startAt?: string | null;
  /** Keep the loaded posts under this name for this history entry, so Back shows them again. */
  keepAs?: string;
  /** Saved list: drop a post as soon as it is unsaved. */
  onSaveChange?: 'remove-unsaved';
}) {
  const { key: entry } = useLocation();
  const keptKey = keepAs ? `${entry}:${keepAs}` : null;
  const [initial] = useState(() => (keptKey ? kept.get(keptKey) : undefined));
  const [posts, setPosts] = useState<Post[]>(() => (initial ? freshen(initial.posts) : []));
  const [cursor, setCursor] = useState<string | null>(initial?.cursor ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'more' | 'error'>(initial ? 'ready' : 'loading');
  const [error, setError] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  // Coming back to a kept list: the screen restores the scroll, so don't jump to the start post.
  const [startShown, setStartShown] = useState(!startAt || !!initial);

  const fetchPage = useCallback(async (from: string | null) => {
    setStatus(from ? 'more' : 'loading'); setError(null);
    try {
      const page = await load(from);
      setPosts((prev) => {
        const base = from ? prev : [];
        const seen = new Set(base.map((p) => p.id));
        return [...base, ...page.items.filter((p) => !seen.has(p.id))];
      });
      setCursor(page.nextCursor);
      setStatus('ready');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t load posts. Check your connection.');
      setStatus('error');
    }
  }, [load]);

  useEffect(() => { if (!initial) void fetchPage(null); }, [fetchPage, initial]);
  useEffect(() => { if (keptKey && status === 'ready') kept.set(keptKey, { posts, cursor }); }, [keptKey, status, posts, cursor]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || status !== 'ready' || !cursor) return;
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) void fetchPage(cursor); }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, status, fetchPage]);

  // Opened from a grid tile: keep loading until the tapped post is in the list, then scroll to it.
  // Stop after 10 pages so a post that has since gone never loads the whole history.
  const pagesForStart = useRef(0);
  useEffect(() => {
    if (startShown || layout !== 'list' || status !== 'ready') return;
    if (posts.some((p) => p.id === startAt)) {
      setStartShown(true);
      requestAnimationFrame(() => document.getElementById(`post-${startAt}`)?.scrollIntoView({ block: 'start' }));
    } else if (cursor && pagesForStart.current < 10) {
      pagesForStart.current += 1;
      void fetchPage(cursor);
    } else {
      setStartShown(true);
    }
  }, [posts, status, cursor, startAt, startShown, layout, fetchPage]);

  const change = (p: Post) => {
    patchPost(p);
    setPosts((list) => (onSaveChange === 'remove-unsaved' && !p.savedByMe
      ? list.filter((x) => x.id !== p.id)
      : list.map((x) => (x.id === p.id ? p : x))));
  };
  const removed = (id: string) => { removePost(id); setPosts((list) => list.filter((x) => x.id !== id)); };
  const blocked = (authorId: string) => { removeAuthor(authorId); setPosts((list) => list.filter((x) => x.author.id !== authorId)); };

  if (status === 'loading') return <p className="feed-foot" role="status">Loading…</p>;
  if (status === 'error' && posts.length === 0) {
    return (
      <div className="feed-foot">
        <p role="alert" className="error">{error}</p>
        <button type="button" className="linkish" onClick={() => void fetchPage(null)}>Try again</button>
      </div>
    );
  }
  if (posts.length === 0) return <section className="empty" style={{ minHeight: 'auto', paddingTop: 24 }}>{empty}</section>;

  return (
    <div className="feed">
      {layout === 'grid'
        ? <PostGrid posts={posts} href={tileHref} />
        : posts.map((p) => (
          <div key={p.id} id={`post-${p.id}`} className="post-anchor">
            <PostCard post={p} onChange={change} onRemoved={removed} onBlocked={blocked} />
          </div>
        ))}
      <div ref={sentinel} />
      {status === 'more' && <p className="feed-foot" role="status">Loading more…</p>}
      {status === 'error' && (
        <div className="feed-foot">
          <p role="alert" className="error">{error}</p>
          <button type="button" className="linkish" onClick={() => void fetchPage(cursor)}>Try again</button>
        </div>
      )}
    </div>
  );
}
