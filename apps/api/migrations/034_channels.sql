-- Channels (PK's list, 19 Dec 2026; first part agreed 21 Dec): a member's own broadcast page.
-- A channel is a group of kind 'channel': always public, only its owner posts, and people
-- follow it rather than join. Its posts are announcements, so followers see them in their feed
-- and anyone on the campus can open the channel, like a public club's announcements.
alter table groups drop constraint groups_kind_check;
alter table groups add constraint groups_kind_check check (kind in ('group', 'club', 'channel'));
alter table groups add constraint channel_shape check (
  kind <> 'channel' or (visibility = 'public' and posting = 'admins_only' and auto_type = 'none' and not student_only)
);
-- One channel per member.
create unique index groups_one_channel_key on groups (created_by) where kind = 'channel';
