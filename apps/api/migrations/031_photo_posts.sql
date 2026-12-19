-- Photo posts without a caption (PK's change list, 19 Dec 2026).
-- A post may have no text when it has a photo. Deleted posts lose their photo, so they are allowed
-- an empty body too.
alter table posts drop constraint posts_body_check;
alter table posts add constraint posts_body_check
  check (char_length(btrim(body)) between 1 and 2000
         or ((event_id is not null or repost_of is not null or image_id is not null or deleted_at is not null)
             and char_length(body) <= 2000));
