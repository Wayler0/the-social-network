-- Verified tick for people (PK's list, 20 Dec 2026): a role admins give in Admin > Members after
-- checking who the person is. It shows as a tick after the name, not as a badge, and is separate
-- from any paid plan.
alter table roles drop constraint roles_role_check;
alter table roles add constraint roles_role_check
  check (role in ('staff', 'student_leader', 'club_leader', 'moderator', 'admin', 'verified'));
