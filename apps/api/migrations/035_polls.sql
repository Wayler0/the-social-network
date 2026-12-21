-- Channel polls (PK's list, 19 Dec 2026; Channels part two, 21 Dec): a channel post can ask a
-- question with 2 to 4 answers. The post's text is the question. Each member picks one answer
-- and may change or take it back; everyone sees the counts.
create table poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts (id) on delete cascade,
  position smallint not null check (position between 0 and 3),
  label text not null check (char_length(label) between 1 and 80),
  unique (post_id, position),
  -- For the vote's foreign key below: an answer always belongs to the post voted on.
  unique (id, post_id)
);

create table poll_votes (
  post_id uuid not null,
  user_id uuid not null references users (id) on delete cascade,
  option_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id),
  foreign key (option_id, post_id) references poll_options (id, post_id) on delete cascade
);
create index poll_votes_option_idx on poll_votes (option_id);
