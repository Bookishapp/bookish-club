-- The close step. Run by hand, once nearly everybody has the new app. Nothing
-- applies this file for you, which is why it isn't in supabase/migrations.
-- It retires what phones that haven't updated still call. Old anonymous takes
-- leave every feed, shelf, search, link, alert, and widget. Not one is deleted,
-- changed, or given a name. Undo with undo-close-old-tea.sql.
-- Safe to run again.
begin;
set local lock_timeout='5s';
do $guard$ begin
 if to_regprocedure('public.bookish_leave_bookmark(uuid,text,text,integer,text,boolean,uuid)') is null
  or to_regprocedure('public.bookish_club_night(uuid,uuid,text,uuid,uuid,text,boolean,uuid)') is null then
  raise exception 'Run the open step first.';
 end if;
end $guard$;

-- Keep each function exactly as it is now, so undoing this can't drift.
create table if not exists bookish_private.tea_close_undo (signature text primary key,definition text not null);
alter table bookish_private.tea_close_undo enable row level security;
revoke all on bookish_private.tea_close_undo from public,anon,authenticated,service_role;
insert into bookish_private.tea_close_undo(signature,definition)
select f,pg_get_functiondef(f::regprocedure) from unnest(array[
 'public.bookish_create_take(uuid,text,text,integer,boolean,uuid)',
 'public.bookish_post_take(uuid,text,text,boolean,integer,integer,uuid)',
 'public.bookish_tea_feed(uuid,text,uuid,integer,integer)',
 'public.bookish_take_action(uuid,text,text)',
 'public.bookish_host_reports(uuid)',
 'public.bookish_moderate_take(uuid,text)',
 'public.bookish_library(uuid)',
 'public.bookish_rate_book(uuid,text,integer,text,boolean)',
 'public.bookish_rating_action(uuid,text,text)',
 'bookish_private.can_view_take(uuid)',
 'bookish_private.can_unseal(uuid)'
]) f on conflict(signature) do nothing;

create or replace function public.bookish_create_take(p_club uuid,p_book text,p_body text,p_page int default null,p_dnf boolean default false,p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 raise exception 'Update Bookish to leave a bookmark under your name.';
end $$;
create or replace function public.bookish_post_take(p_club uuid,p_book text,p_body text,p_signed boolean default false,p_page int default 0,p_chapter int default null,p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 raise exception 'Update Bookish to leave a bookmark under your name.';
end $$;

-- Every link, sip, notice, and count already asks these two first.
create or replace function bookish_private.can_view_take(p_take uuid) returns boolean language sql stable security definer set search_path='' as $$
 select false
$$;
create or replace function bookish_private.can_unseal(p_take uuid) returns boolean language sql stable security definer set search_path='' as $$
 select false
$$;
-- A shipped phone never shows the server's reason when a post fails. It does show
-- the feed, so the feed is one note from Bookish and nothing anybody wrote.
create or replace function public.bookish_tea_feed(p_club uuid,p_book text,p_parent uuid default null,p_limit int default 30,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform bookish_private.require_member(p_club);
 if p_parent is not null or coalesce(p_offset,0)>0 then return '[]'::jsonb;end if;
 return jsonb_build_array(jsonb_build_object('id','b0000000-0000-4000-8000-000000000001','parent_id',null,
  'body','A note from Bookish: Update Bookish to read and leave bookmarks. This version can’t post anymore.',
  'page',0,'did_not_finish',false,'sealed',false,'sips',0,'sipped',false,'reply_count',0,'created_at',now()));
end $$;
create or replace function public.bookish_take_action(p_take uuid,p_action text,p_reason text default null) returns void language plpgsql security definer set search_path='' as $$
begin
 raise exception 'This conversation is unavailable.';
end $$;
create or replace function public.bookish_host_reports(p_club uuid) returns table(report_id uuid,take_id uuid,body text,reason text,due_at timestamptz,host_status text,review_status text) language plpgsql stable security definer set search_path='' as $$
begin
 perform bookish_private.require_host(p_club);return;
end $$;
create or replace function public.bookish_moderate_take(p_take uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
begin
 raise exception 'This conversation is unavailable.';
end $$;

-- The shelf keeps its stars and loses its quotes. The saved quote and who chose
-- to sign it stay exactly as they were, in private storage.
create or replace function public.bookish_library(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);
 select jsonb_build_object('club',jsonb_build_object('id',c.id,'name',c.name,'created_at',c.created_at),'books',coalesce((
 select jsonb_agg(jsonb_build_object('book',bookish_private.library_book(cb.book_id),'status',cb.status,
 'started_at',cb.started_at,'finished_at',cb.finished_at,'mean_hearts',agg.mean_hearts,'rated_count',agg.rated_count,
 'member_count',(select count(*) from public.bookish_members m join public.bookish_profiles p on p.id=m.user_id where m.club_id=p_club and p.banned_at is null),
 'my_rating',(select jsonb_build_object('hearts',r.hearts,'take',coalesce(r.private_line,''),'anonymous',true) from bookish_private.book_ratings r where r.club_id=p_club and r.book_id=cb.book_id and r.user_id=auth.uid()),
 'favorite_take',null)
 order by (cb.status='reading') desc,cb.finished_at desc nulls last,cb.started_at desc nulls last,cb.book_id)
 from public.bookish_club_books cb cross join lateral (
 select count(*)::int rated_count,case when count(*)>=5 then round(avg(r.hearts),1) end mean_hearts
 from bookish_private.book_ratings r join public.bookish_members m on m.club_id=r.club_id and m.user_id=r.user_id and m.ratings_public
 join public.bookish_profiles p on p.id=r.user_id and p.banned_at is null
 where r.club_id=p_club and r.book_id=cb.book_id
 ) agg where cb.club_id=p_club),'[]'::jsonb)) into result from public.bookish_clubs c where c.id=p_club;
 return result;
end $$;
-- An old phone can still save stars. Its one line is kept, just for the writer.
create or replace function public.bookish_rate_book(p_club uuid,p_book text,p_hearts integer,p_take text,p_anonymous boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if p_anonymous is null then raise exception 'Choose an attribution: as me or anonymous.';end if;
 perform public.bookish_rate_privately(p_club,p_book,p_hearts,p_take);
 return (select x from jsonb_array_elements(public.bookish_library(p_club)->'books') x where x->'book'->>'id'=p_book);
end $$;
create or replace function public.bookish_rating_action(p_rating uuid,p_action text,p_reason text default null) returns void
language plpgsql security definer set search_path='' as $$
begin
 raise exception 'This take is unavailable.';
end $$;
commit;
notify pgrst,'reload schema';
