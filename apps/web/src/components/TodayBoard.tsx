import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getAnnouncements, type Announcement } from '../lib/community';
import { timeAgo } from '../lib/feed';
import { Avatar } from './Avatar';
import { RichText } from './RichText';
import { VerifiedTick } from './VerifiedTick';

/**
 * Today board at the top of Home (CLAUDE.md section 4.7): pinned announcements from verified offices.
 * Urgent ones always show. Normal ones start folded into one line, so posts come into view sooner (PK's list, 20 Dec 2026).
 */
export function TodayBoard() {
  const [pins, setPins] = useState<Announcement[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    getAnnouncements().then((page) => setPins(page.items.filter((a) => a.pinned))).catch(() => setPins([]));
  }, []);

  if (!pins || pins.length === 0) return null;
  const urgent = pins.filter((a) => a.urgency === 'urgent');
  const normal = pins.filter((a) => a.urgency === 'normal');

  return (
    <section className="today" aria-labelledby="today-title">
      <div className="today-head">
        <h2 id="today-title">Today</h2>
        <Link to="/today" className="linkish">See all</Link>
      </div>
      {urgent.map((a) => <AnnouncementCard key={a.id} a={a} />)}
      {normal.length > 0 && (open
        ? <>
            {normal.map((a) => <AnnouncementCard key={a.id} a={a} />)}
            <button type="button" className="linkish today-toggle" onClick={() => setOpen(false)}>Hide announcements</button>
          </>
        : <button type="button" className="today-collapsed" onClick={() => setOpen(true)} aria-expanded="false">
            {normal.length} pinned announcement{normal.length === 1 ? '' : 's'} · Show
          </button>)}
    </section>
  );
}

export function AnnouncementCard({ a, action }: { a: Announcement; action?: React.ReactNode }) {
  return (
    <article className={`announcement${a.urgency === 'urgent' ? ' urgent' : ''}`}>
      <header className="announcement-head">
        <Avatar name={a.office.name} photoUrl={a.office.photoUrl} size={32} />
        <div className="post-who">
          <div className="post-name"><strong>{a.office.name}</strong>{a.office.verified && <VerifiedTick />}</div>
          <div className="post-meta">
            {a.urgency === 'urgent' && <span className="urgent-label">Urgent · </span>}
            <time dateTime={a.createdAt}>{timeAgo(a.createdAt)}</time>
          </div>
        </div>
        {action}
      </header>
      <h3 className="announcement-title">{a.title}</h3>
      <p className="announcement-body"><RichText text={a.body} /></p>
    </article>
  );
}
