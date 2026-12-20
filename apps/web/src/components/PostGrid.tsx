import { Link } from 'react-router-dom';
import type { Post } from '../lib/feed';
import { dateTile } from '../lib/events';
import { Icon } from './Icon';

/** The picture a tile shows: the post's photo, a shared event's poster, or a repost's photo. */
function tileImage(p: Post): string | null {
  if (p.image) return p.image.url;
  if (p.event?.image) return p.event.image.url;
  if (p.repostOf?.available && p.repostOf.image) return p.repostOf.image.url;
  return null;
}

/** The words a tile shows when it has no picture. */
function tileText(p: Post): string {
  if (p.body) return p.body;
  if (p.event) return p.event.title;
  if (p.repostOf?.available) return p.repostOf.body;
  return '';
}

/** Text-only tiles take turns with these soft colours, so a row of them doesn't look flat. */
const TINTS = ['violet', 'mint', 'sunshine', 'coral'] as const;

/**
 * Profile posts as small previews, three to a row (team, 19 Dec 2026). A tap opens `href`:
 * the profile's posts as a feed, starting at that post (or the post itself by default).
 * Photos fill the tile; text posts show their first lines on a soft colour; a shared event
 * without a poster shows its date and title. Each tile shows its likes.
 */
export function PostGrid({ posts, href = (p) => `/post/${p.id}` }: { posts: Post[]; href?: (p: Post) => string }) {
  return (
    <ul className="post-grid">
      {posts.map((p, i) => {
        const img = tileImage(p);
        const text = tileText(p);
        const label = `${p.event ? 'Event' : p.repostOf ? 'Repost' : 'Post'}: ${text.slice(0, 80) || 'photo'}`;
        return (
          <li key={p.id}>
            <Link to={href(p)} className={`post-tile${img ? '' : ` tile-plain tile-${TINTS[i % TINTS.length]}`}`} aria-label={label}>
              {img
                ? <img src={img} alt="" loading="lazy" decoding="async" />
                : p.event && !p.body
                  ? <span className="tile-event">
                      <span className="tile-date">{`${dateTile(p.event.startsAt).month} ${dateTile(p.event.startsAt).day}`}</span>
                      <span className="tile-text">{p.event.title}</span>
                    </span>
                  : <span className="tile-text">{text}</span>}
              {p.repostOf && <Icon name="repost" size={16} className="tile-badge" />}
              {p.likeCount > 0 && <span className="tile-likes"><Icon name="heart" size={14} />{p.likeCount}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
