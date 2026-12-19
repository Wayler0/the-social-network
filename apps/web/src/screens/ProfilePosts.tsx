import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { PostList } from '../components/PostList';
import { useAuth } from '../lib/auth';
import { getSaved, getUser, getUserPosts } from '../lib/feed';

/**
 * A profile's posts as a feed, opened from a tile in its grid (team, 19 Dec 2026): it starts at
 * the tapped post (?start=) and scrolls on to the next ones. Comments and details open only when
 * you open a post, as on Home. Works for your posts, your saved posts and other members' posts.
 */
export function ProfilePosts({ which }: { which: 'mine' | 'saved' | 'user' }) {
  const { id = '' } = useParams();
  const { me } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [start] = useState(() => params.get('start'));
  const [name, setName] = useState<string | null>(null);
  const userId = which === 'user' ? id : me?.id;

  const load = useCallback(
    (cursor: string | null) => (which === 'saved' ? getSaved(cursor) : getUserPosts(userId!, cursor)),
    [which, userId],
  );
  useEffect(() => {
    if (which !== 'user') return;
    let alive = true;
    getUser(id).then((u) => { if (alive) setName(u.name); }).catch(() => { /* the title falls back to "Posts" */ });
    return () => { alive = false; };
  }, [which, id]);

  // Remember the last post tapped, so Back from it returns to that post rather than the first one.
  const remember = useCallback((postId: string) => setParams({ start: postId }, { replace: true }), [setParams]);

  if (!userId) return null;
  const title = which === 'saved' ? 'Saved' : which === 'user' && name ? name : 'Posts';

  return (
    <>
      <header className="topbar">
        <button type="button" className="icon-btn" aria-label="Back" onClick={() => navigate(-1)}><Icon name="back" /></button>
        <h1 className="topbar-title">{title}</h1>
        <span style={{ width: 44 }} />
      </header>
      <PostList key={`${which}:${userId}`} load={load} startAt={start} onPostTap={remember}
        onSaveChange={which === 'saved' ? 'remove-unsaved' : undefined}
        empty={<p>{which === 'saved' ? 'No saved posts yet.' : 'No posts yet.'}</p>} />
    </>
  );
}
