import { useState } from 'react';
import { ApiError } from '../lib/api';
import { pollPercents, votePoll, type Poll } from '../lib/feed';
import { Icon } from './Icon';

/**
 * A channel poll under its question. Tap an answer to pick it; once you have answered (and
 * always for the channel's owner) each answer shows its share. Tap another answer to change,
 * or take your answer back. Nobody sees who picked what.
 */
export function PollBox({ postId, poll, showResults, onChange }:
  { postId: string; poll: Poll; showResults: boolean; onChange: (p: Poll) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const results = showResults || poll.myVote !== null;
  const percents = pollPercents(poll);

  async function vote(optionId: string | null) {
    if (busy || optionId === poll.myVote) return;
    setBusy(true); setError(null);
    const before = poll;
    // Show the change at once; the server's counts replace it.
    const options = poll.options.map((o) => ({
      ...o, votes: o.votes + (o.id === optionId ? 1 : 0) - (o.id === poll.myVote ? 1 : 0),
    }));
    onChange({ options, myVote: optionId, totalVotes: poll.totalVotes + (optionId ? (poll.myVote ? 0 : 1) : -1) });
    try { onChange(await votePoll(postId, optionId)); }
    catch (err) { onChange(before); setError(err instanceof ApiError ? err.message : 'Your answer didn’t save. Try again.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="poll">
      {poll.options.map((o, i) => {
        const mine = o.id === poll.myVote;
        return (
          <button key={o.id} type="button" className={`poll-option${results ? ' result' : ''}${mine ? ' mine' : ''}`}
            aria-pressed={mine} disabled={busy} onClick={() => void vote(o.id)}>
            {results && <span className="poll-fill" style={{ width: `${percents[i]}%` }} aria-hidden="true" />}
            <span className="poll-label">{o.label}{mine && <Icon name="check" size={16} />}</span>
            {results && <span className="poll-percent">{percents[i]}%</span>}
          </button>
        );
      })}
      <p className="post-meta poll-foot">
        {poll.totalVotes === 0 ? 'No answers yet' : `${poll.totalVotes} ${poll.totalVotes === 1 ? 'answer' : 'answers'}`}
        {poll.myVote && <> · <button type="button" className="linkish" disabled={busy} onClick={() => void vote(null)}>Take back my answer</button></>}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
