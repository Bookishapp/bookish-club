-- Read-only. Run it before and after every step in out/GO-LIVE.md. Counts and yes or no only.
-- No names, words, or authors leave the database.
with f(step,name) as (values
 ('open','public.bookish_log_bookmark_page(uuid,text,integer,boolean,boolean,uuid,boolean)'),
 ('open','public.bookish_bookmark_place(uuid)'),
 ('open','public.bookish_leave_bookmark(uuid,text,text,integer,text,boolean,uuid)'),
 ('open','public.bookish_bookmarks(uuid,text,uuid,integer,integer)'),
 ('open','public.bookish_my_bookmarks(uuid,text,integer)'),
 ('open','public.bookish_sip_bookmark(uuid,boolean)'),
 ('open','public.bookish_bookmark_action(uuid,text,text)'),
 ('open','public.bookish_bookmark_reports(uuid)'),
 ('open','public.bookish_moderate_bookmark(uuid,text)'),
 ('open','public.bookish_club_notices(integer,integer)'),
 ('open','public.bookish_shelf(uuid)'),
 ('open','public.bookish_rate_privately(uuid,text,integer,text)'),
 ('open','public.bookish_club_night(uuid,uuid,text,uuid,uuid,text,boolean,uuid)'),
 ('open','public.bookish_sealed_bookmark(uuid)'))
select
 (select bool_and(coalesce(has_function_privilege('authenticated',to_regprocedure(name),'execute'),false)
  and not coalesce(has_function_privilege('anon',to_regprocedure(name),'execute'),false)) from f) as new_app_ready,
 (select bool_and(not coalesce(has_function_privilege('authenticated',to_regprocedure(name),'execute'),false)
  and not coalesce(has_function_privilege('anon',to_regprocedure(name),'execute'),false)) from f) as new_app_off,
 (select count(*)=7 from pg_trigger where not tgisinternal and tgenabled='O'
  and tgname in ('night_schedule','night_leave','night_cycle','night_open','night_conflict','night_sweep')) as club_night_on,
 to_regclass('bookish_private.tea_close_undo') is null as old_app_can_post,
 (select count(*) from public.bookish_takes where anonymous) as old_takes_kept,
 (select count(*) from public.bookish_takes where not anonymous) as signed_bookmarks,
 not has_table_privilege('authenticated','public.bookish_takes','select') as tables_closed;
