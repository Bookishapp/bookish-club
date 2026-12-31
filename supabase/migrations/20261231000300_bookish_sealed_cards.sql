-- The last part of the open step: what a sealed bookmark card may say.
-- One new read-only call. It changes no table and no function a shipped phone uses,
-- so today's store app keeps sending its own cards through bookish_message_card.
-- A card or a link is never an access token. This never returns the words or the page.
-- The words still come only from bookish_bookmarks, behind can_view_bookmark.
-- Safe to run again.
begin;
set local lock_timeout='5s';
create or replace function public.bookish_sealed_bookmark(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare t public.bookish_takes;author uuid;cycle public.bookish_club_books;card jsonb;
begin
 select * into t from public.bookish_takes where id=p_id;
 select a.author_id into author from bookish_private.take_authors a
 join public.bookish_profiles p on p.id=a.author_id and p.banned_at is null where a.take_id=p_id;
 -- A deleted bookmark, one taken down, a reply, an old anonymous take, and a made-up
 -- link all get the same answer, so nobody can tell an old take was ever there.
 if t.id is null or t.anonymous or t.signed_name is null or t.parent_id is not null
  or t.hidden or t.legacy_length_hidden or author is null
  or exists(select 1 from bookish_private.content_removals r where r.kind='member' and r.target_id=author)
 then return jsonb_build_object('state','gone');end if;
 -- Outside the club, not even the club's name.
 if not bookish_private.is_member(t.club_id) then return jsonb_build_object('state','outside');end if;
 card:=jsonb_build_object('club_id',t.club_id);
 -- Only a block on a named reader counts. A block on an anonymous writer must never
 -- show up here, because that would say who wrote it.
 if exists(select 1 from bookish_private.bookmark_blocks b where b.user_id=auth.uid() and b.author_id=author)
  or exists(select 1 from bookish_private.content_hides h where h.user_id=auth.uid() and h.kind='member' and h.target_id=author)
 then return card||jsonb_build_object('state','blocked');end if;
 if exists(select 1 from bookish_private.hidden_takes h where h.user_id=auth.uid() and h.take_id=t.id)
 then return card||jsonb_build_object('state','hidden');end if;
 select * into cycle from public.bookish_club_books where club_id=t.club_id and book_id=t.book_id;
 if cycle.status is distinct from 'reading' or t.created_at<cycle.reading_started_at
 then return card||jsonb_build_object('state','past');end if;
 card:=card||jsonb_build_object('from',t.signed_name,'mine',author=auth.uid());
 -- Only its writer is told that everybody has to finish the book first, so the app can say so before they send it.
 if author=auth.uid() then card:=card||jsonb_build_object('finish_only',t.finish_only or t.did_not_finish);end if;
 if bookish_private.can_view_bookmark(t.id) then return card||jsonb_build_object('state','open');end if;
 -- Between two editions the page doesn't match, so it waits for the last page.
 return card||jsonb_build_object('state','sealed','opens',case when t.finish_only or t.did_not_finish
  or bookish_private.other_edition(t.club_id,t.book_id) then 'finish' else 'page' end);
end $$;
revoke all on function public.bookish_sealed_bookmark(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_sealed_bookmark(uuid) to authenticated;
commit;
notify pgrst,'reload schema';
