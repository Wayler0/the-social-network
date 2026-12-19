-- When the member ticked "I agree to the Terms and Privacy policy" (team, 19 Dec 2026).
-- Null for members who joined before the checkbox: the app asks them once.
alter table users add column terms_accepted_at timestamptz;
