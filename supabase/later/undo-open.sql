-- Undoes the open step without deleting a word. Bookmarks, replies, private lines,
-- and bowl takes stay in storage, and running the three open files again brings them back.
-- Only for before the new app is on phones: an updated phone can't read bookmarks,
-- post, or save stars until the open step is back. After that, fix forward.
begin;
set local lock_timeout='5s';
do $guard$ begin
 if to_regclass('bookish_private.tea_close_undo') is not null then
  raise exception 'Run undo-close-old-tea.sql first.';
 end if;
end $guard$;
-- Works from wherever the open step stopped, including between its three files.
do $undo$ declare f text;t record;begin
 foreach f in array array[
  'public.bookish_log_bookmark_page(uuid,text,integer,boolean,boolean,uuid,boolean)',
  'public.bookish_bookmark_place(uuid)',
  'public.bookish_leave_bookmark(uuid,text,text,integer,text,boolean,uuid)',
  'public.bookish_bookmarks(uuid,text,uuid,integer,integer)',
  'public.bookish_my_bookmarks(uuid,text,integer)',
  'public.bookish_sip_bookmark(uuid,boolean)',
  'public.bookish_bookmark_action(uuid,text,text)',
  'public.bookish_bookmark_reports(uuid)',
  'public.bookish_moderate_bookmark(uuid,text)',
  'public.bookish_club_notices(integer,integer)',
  'public.bookish_shelf(uuid)',
  'public.bookish_rate_privately(uuid,text,integer,text)',
  'public.bookish_club_night(uuid,uuid,text,uuid,uuid,text,boolean,uuid)',
  'public.bookish_sealed_bookmark(uuid)'
 ] loop
  continue when to_regprocedure(f) is null;
  execute format('revoke execute on function %s from public,anon,authenticated',f);
  if has_function_privilege('authenticated',to_regprocedure(f),'execute') or has_function_privilege('anon',to_regprocedure(f),'execute') then
   raise exception 'Still on after undo: %',f;
  end if;
 end loop;
 -- Freeze club night where it stands. Nothing expires, returns, or clears while it's off.
 for t in select tgname,tgrelid::regclass as tbl from pg_trigger where not tgisinternal
  and (tgname,tgrelid) in (select n,to_regclass(r) from (values
   ('night_schedule','public.bookish_meetings'),
   ('night_leave','public.bookish_members'),
   ('night_cycle','public.bookish_club_books'),
   ('night_open','public.bookish_club_books'),
   ('night_conflict','bookish_private.actor_blocks'),
   ('night_sweep','bookish_private.auth_attempts'),
   ('night_sweep','bookish_private.meeting_reminders')) w(n,r))
 loop execute format('alter table %s disable trigger %I',t.tbl,t.tgname);end loop;
end $undo$;
-- The four shared functions keep skipping signed rows, so an old phone never sees one.
commit;
notify pgrst,'reload schema';
