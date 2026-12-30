-- The open step. Everything here is an addition.
-- Phones that haven't updated keep calling the November functions, which read
-- and post anonymous takes exactly as before and never return a signed bookmark.
-- Updated phones call only the new names below, which never return an anonymous
-- take. The November functions retire later, by hand: supabase/later/.
-- Safe to run again.
begin;
set local lock_timeout='5s';
alter table public.bookish_takes drop constraint if exists bookish_tea_anonymous;
alter table public.bookish_takes add column if not exists finish_only boolean not null default false;
alter table public.bookish_page_log add column if not exists different_edition boolean;
alter table bookish_private.book_ratings add column if not exists private_line text
 check (length(private_line)<=280);
-- Direct table reads must stay closed even if a later API grant is broad.
drop policy if exists tea_member on public.bookish_takes;
revoke all on public.bookish_takes,public.bookish_take_reactions from public,anon,authenticated;
-- Blocking an anonymous writer must not make a named friend's bookmarks vanish,
-- which would say who wrote it. Only a block on a signed bookmark lands here.
create table if not exists bookish_private.bookmark_blocks (
 user_id uuid not null references public.bookish_profiles(id) on delete cascade,
 author_id uuid not null references public.bookish_profiles(id) on delete cascade,
 primary key(user_id,author_id)
);
alter table bookish_private.bookmark_blocks enable row level security;
revoke all on bookish_private.bookmark_blocks from public,anon,authenticated,service_role;

-- Four shared pieces learn that signed rows exist. Anonymous rows behave the same.
create or replace function bookish_private.filter_take() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform bookish_private.require_member(new.club_id);perform bookish_private.require_terms();
 if length(trim(new.body)) not between 1 and 280 then raise exception 'A take needs 1 to 280 characters.';end if;
 if bookish_private.tea_verdict(new.club_id,new.body)<>'allowed' then raise exception 'Spill about the book, never personal information or the club.';end if;
 if new.anonymous and new.signed_name is not null then raise exception 'The Tea is anonymous.';end if;
 if not new.anonymous and nullif(trim(new.signed_name),'') is null then raise exception 'A bookmark needs a signature.';end if;
 return new;
end $$;
create or replace function bookish_private.can_view_take(p_take uuid) returns boolean language sql stable security definer set search_path='' as $$
 with recursive chain as (
  select t.id,t.parent_id,t.club_id,(t.hidden or t.legacy_length_hidden or not t.anonymous) hidden,0 depth from public.bookish_takes t where t.id=p_take
  union all select t.id,t.parent_id,t.club_id,(t.hidden or t.legacy_length_hidden or not t.anonymous) hidden,c.depth+1 from public.bookish_takes t join chain c on c.parent_id=t.id where c.depth<10
 )
 select exists(select 1 from chain) and not exists(
  select 1 from chain c left join bookish_private.take_authors a on a.take_id=c.id
  left join public.bookish_profiles p on p.id=a.author_id
  where c.hidden or not bookish_private.is_member(c.club_id) or a.author_id is null or p.banned_at is not null
   or exists(select 1 from bookish_private.hidden_takes h where h.take_id=c.id and h.user_id=auth.uid())
   or exists(select 1 from bookish_private.actor_blocks ab where ab.user_id=auth.uid() and ab.author_id=a.author_id)
   or exists(select 1 from bookish_private.blocks b where b.user_id=auth.uid() and b.take_id=c.id)
 )
$$;
create or replace function public.bookish_host_reports(p_club uuid) returns table(report_id uuid,take_id uuid,body text,reason text,due_at timestamptz,host_status text,review_status text) language plpgsql stable security definer set search_path='' as $$
begin perform bookish_private.require_host(p_club);
 return query select r.id,t.id,case when bookish_private.can_unseal(t.id) then t.body end,r.reason,r.due_at,r.host_status,r.review_status from bookish_private.reports r join public.bookish_takes t on t.id=r.take_id where t.club_id=p_club and t.anonymous and r.host_status='pending' order by r.created_at limit 100;
end $$;
create or replace function bookish_private.notify_take() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.bookish_notifications(club_id,user_id,kind,target_id)
 select t.club_id,m.user_id,'new_take',t.id from public.bookish_takes t
 join public.bookish_club_books cb on cb.club_id=t.club_id and cb.book_id=t.book_id
 join public.bookish_members m on m.club_id=t.club_id
 join public.bookish_profiles p on p.id=m.user_id and p.banned_at is null
 left join lateral(select l.page,l.finished from public.bookish_page_log l where l.club_id=t.club_id and l.book_id=t.book_id and l.user_id=m.user_id and l.logged_at>=cb.reading_started_at order by l.logged_at desc,l.id desc limit 1) l on true
 where t.id=new.take_id and t.anonymous and m.user_id<>new.author_id and not t.hidden
 and (coalesce(l.finished,false) or (not t.did_not_finish and coalesce(l.page,0)>=t.spoiler_page))
 and not exists(select 1 from bookish_private.actor_blocks b where b.user_id=m.user_id and b.author_id=new.author_id)
 on conflict do nothing;return new;
end $$;

-- Edition is a private reader choice for this cycle. An old phone's progress has
-- no edition field, so retain the most recent explicit choice.
create or replace function bookish_private.other_edition(p_club uuid,p_book text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select l.different_edition from public.bookish_page_log l
 join public.bookish_club_books cb using(club_id,book_id)
 where l.club_id=p_club and l.book_id=p_book and l.user_id=auth.uid()
 and l.logged_at>=cb.reading_started_at and l.different_edition is not null
 order by l.logged_at desc,l.id desc limit 1),false)
$$;

create or replace function public.bookish_log_bookmark_page(p_club uuid,p_book text,p_page int,p_finished boolean,p_dnf boolean,p_request uuid,p_different boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 if p_different is null then raise exception 'Choose an edition.';end if;
 rid:=public.bookish_log_reading(p_club,p_book,p_page,p_finished,p_dnf,p_request);
 update public.bookish_page_log set different_edition=p_different
 where id=rid and user_id=auth.uid() and different_edition is null;
 if not found and exists(select 1 from public.bookish_page_log where id=rid and different_edition is distinct from p_different)
 then raise exception 'Use the same edition for a retry.';end if;
 return rid;
end $$;

-- The same reading room an old phone sees, plus the edition choice, in club order.
create or replace function public.bookish_bookmark_place(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb:=public.bookish_reading_together(p_club);
begin
 if r->'book'->>'id' is null then return r;end if;
 return r||jsonb_build_object('different_edition',bookish_private.other_edition(p_club,r->'book'->>'id'),
 'members',(select coalesce(jsonb_agg(x.reader order by m.joined_at,m.user_id),'[]'::jsonb)
  from jsonb_array_elements(r->'members') x(reader)
  join public.bookish_members m on m.club_id=p_club and m.user_id=(x.reader->>'user_id')::uuid));
end $$;

-- A chain must terminate at a real root. Check the latest log, never a
-- historical maximum, even for hosts, the author, and direct child requests.
create or replace function bookish_private.can_view_bookmark(p_take uuid) returns boolean
language sql stable security definer set search_path='' as $$
 with recursive chain as (
  select t.id,t.parent_id,1 as depth from public.bookish_takes t where t.id=p_take
  union all
  select t.id,t.parent_id,c.depth+1 from chain c join public.bookish_takes t on t.id=c.parent_id
  where c.depth<10
 )
 select exists(select 1 from chain where parent_id is null) and not exists(
  select 1 from chain path join public.bookish_takes c on c.id=path.id
  left join bookish_private.take_authors a on a.take_id=c.id
  left join public.bookish_profiles p on p.id=a.author_id
  left join public.bookish_club_books cb using(club_id,book_id)
  left join lateral (
   select l.page,l.finished from public.bookish_page_log l
   where l.user_id=auth.uid() and l.club_id=c.club_id and l.book_id=c.book_id
   and l.logged_at>=cb.reading_started_at order by l.logged_at desc,l.id desc limit 1
  ) progress on true
  where c.anonymous or c.signed_name is null or c.hidden or c.legacy_length_hidden
   or cb.status is distinct from 'reading' or c.created_at<cb.reading_started_at
   or not bookish_private.is_member(c.club_id) or p.id is null or p.banned_at is not null
   or not bookish_private.content_visible('club',c.club_id)
   or progress.page is null or (not progress.finished and
     (progress.page<c.spoiler_page or c.did_not_finish or c.finish_only
      or bookish_private.other_edition(c.club_id,c.book_id)))
   or exists(select 1 from bookish_private.hidden_takes h where h.take_id=c.id and h.user_id=auth.uid())
   or exists(select 1 from bookish_private.bookmark_blocks bb where bb.user_id=auth.uid() and bb.author_id=a.author_id)
   or exists(select 1 from bookish_private.content_hides h where h.user_id=auth.uid() and h.kind='member' and h.target_id=a.author_id)
   or exists(select 1 from bookish_private.content_removals cr where cr.kind='member' and cr.target_id=a.author_id)
 )
$$;
create or replace function public.bookish_leave_bookmark(p_club uuid,p_book text,p_body text,p_page int,p_name text,p_different boolean,p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare tid uuid;parent public.bookish_takes;total int;depth int;signature text;
begin
 perform bookish_private.require_member(p_club);perform bookish_private.require_terms();
 if not exists(select 1 from public.bookish_club_books where club_id=p_club and book_id=p_book and status='reading' for share) then raise exception 'Choose a club book.';end if;
 if p_body is null or length(p_body) not between 1 and 280 or p_body !~ '[^[:space:]]' then raise exception 'A take needs 1 to 280 characters.';end if;
 select pages into total from public.bookish_books where id=p_book;
 if p_page is null or p_page<1 or p_page>coalesce(total,100000) then raise exception 'Choose a page in this book.';end if;
 if bookish_private.tea_verdict(p_club,p_body)<>'allowed' then raise exception 'Spill about the book, never personal information or the club.';end if;
 select trim(display_name) into signature from public.bookish_profiles where id=auth.uid() for update;
 if nullif(signature,'') is null or lower(signature)='anonymous' or signature !~ '[^[:space:]]' or signature is distinct from p_name then raise exception 'Check your display name and try again.';end if;
 if (select count(*) from bookish_private.tea_post_events where author_id=auth.uid() and posted_at>clock_timestamp()-interval '1 minute')>=10 then raise exception 'Let this sip settle for a moment.';end if;
 if p_parent is not null then
  select * into parent from public.bookish_takes where id=p_parent;
  if parent.club_id is distinct from p_club or parent.book_id is distinct from p_book or not bookish_private.can_view_bookmark(p_parent) then raise exception 'This conversation is unavailable or sealed.';end if;
  with recursive chain as(select id,parent_id,1 d from public.bookish_takes where id=p_parent union all select t.id,t.parent_id,c.d+1 from public.bookish_takes t join chain c on t.id=c.parent_id where c.d<=10) select max(d) into depth from chain;
  if depth>=10 then raise exception 'Start a fresh take.';end if;
 end if;
 insert into bookish_private.tea_post_events(author_id) values(auth.uid());
 insert into public.bookish_takes(club_id,book_id,body,spoiler_page,anonymous,signed_name,finish_only,parent_id)
 values(p_club,p_book,trim(p_body),p_page,false,signature,coalesce(p_different,true) or bookish_private.other_edition(p_club,p_book),p_parent) returning id into tid;
 insert into bookish_private.take_authors values(tid,auth.uid());
 return jsonb_build_object('id',tid,'status','posted');
end $$;

create or replace function public.bookish_bookmarks(p_club uuid,p_book text,p_parent uuid default null,p_limit int default 30,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result from (
 select t.id,t.parent_id,t.body,t.signed_name,
 exists(select 1 from bookish_private.take_authors a where a.take_id=t.id and a.author_id=auth.uid()) mine,
 case when t.did_not_finish then null else t.spoiler_page end page,t.did_not_finish,
 false sealed,
 (select count(*) from public.bookish_take_reactions r where r.take_id=t.id) sips,
 exists(select 1 from public.bookish_take_reactions r where r.take_id=t.id and r.user_id=auth.uid()) sipped,
 (select count(*) from public.bookish_takes r where r.parent_id=t.id and bookish_private.can_view_bookmark(r.id)) reply_count,t.created_at
 from public.bookish_takes t where t.club_id=p_club and t.book_id=p_book and t.parent_id is not distinct from p_parent
 and not t.anonymous and bookish_private.can_view_bookmark(t.id)
 order by t.created_at desc,t.id limit least(greatest(coalesce(p_limit,30),1),100) offset least(greatest(coalesce(p_offset,0),0),10000)
 ) x;return result;
end $$;
create or replace function public.bookish_my_bookmarks(p_club_id uuid,p_book_id text,p_limit int)
returns table(id uuid,page int,body text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select t.id,t.spoiler_page,t.body,t.created_at
 from public.bookish_takes t join bookish_private.take_authors a on t.id=a.take_id
 where t.club_id=p_club_id and t.book_id=p_book_id and a.author_id=auth.uid()
 and t.parent_id is null and bookish_private.can_view_bookmark(t.id)
 order by t.spoiler_page,t.created_at,t.id limit least(100,greatest(0,coalesce(p_limit,30)))
$$;

create or replace function public.bookish_sip_bookmark(p_take uuid,p_sip boolean default true) returns void language plpgsql security definer set search_path='' as $$
begin
 perform bookish_private.require_terms();
 if not bookish_private.can_view_bookmark(p_take) then raise exception 'This conversation is unavailable or sealed.';end if;
 if p_sip is null then raise exception 'Choose a sip.';end if;
 if p_sip then insert into public.bookish_take_reactions values(p_take,auth.uid(),'🍵') on conflict(take_id,user_id) do nothing;
 else delete from public.bookish_take_reactions where take_id=p_take and user_id=auth.uid();end if;
end $$;
create or replace function public.bookish_bookmark_action(p_take uuid,p_action text,p_reason text default null) returns void language plpgsql security definer set search_path='' as $$
declare author uuid;
begin
 perform bookish_private.require_terms();
 if not bookish_private.can_view_bookmark(p_take) then raise exception 'This conversation is unavailable.';end if;
 select a.author_id into author from bookish_private.take_authors a where a.take_id=p_take;
 if p_action='delete' and author=auth.uid() then
  -- Replies go with it. While a report on any of them waits for the safety team, it leaves every
  -- feed but stays in their queue, so deleting can't erase what somebody reported.
  if exists(with recursive under as(select p_take id,1 d union all select t.id,u.d+1 from public.bookish_takes t join under u on t.parent_id=u.id where u.d<=10)
   select 1 from under u join bookish_private.reports r on r.take_id=u.id where r.review_status='pending')
  then update public.bookish_takes set hidden=true where id=p_take;
  else delete from public.bookish_takes where id=p_take;end if;
  return;
 end if;
 if p_action='block' then
  if author=auth.uid() then raise exception 'This is your own bookmark.';end if;
  insert into bookish_private.bookmark_blocks values(auth.uid(),author) on conflict do nothing;
  -- The name is on it, so this is the same as blocking the reader. The bowl honors it too.
  insert into bookish_private.actor_blocks values(auth.uid(),author) on conflict do nothing;
  delete from public.bookish_take_reactions where take_id=p_take and user_id=auth.uid();
 elsif p_action='report' then
  insert into bookish_private.reports(take_id,reporter_id,reason) values(p_take,auth.uid(),p_reason) on conflict do nothing;
 elsif p_action is distinct from 'hide' then raise exception 'Choose report, hide, block or delete.';
 end if;
 insert into bookish_private.hidden_takes values(auth.uid(),p_take) on conflict do nothing;
end $$;
-- A host's report queue can't spoil the host. The safety team's queue sees every report.
create or replace function public.bookish_bookmark_reports(p_club uuid) returns table(report_id uuid,take_id uuid,body text,reason text,due_at timestamptz,host_status text,review_status text) language plpgsql stable security definer set search_path='' as $$
begin perform bookish_private.require_host(p_club);
 return query select r.id,t.id,t.body,r.reason,r.due_at,r.host_status,r.review_status from bookish_private.reports r join public.bookish_takes t on t.id=r.take_id where t.club_id=p_club and not t.anonymous and r.host_status='pending' and bookish_private.can_view_bookmark(t.id) order by r.created_at limit 100;
end $$;
create or replace function public.bookish_moderate_bookmark(p_take uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare cid uuid;begin
 if not bookish_private.can_view_bookmark(p_take) then raise exception 'This conversation is unavailable.';end if;
 select club_id into cid from public.bookish_takes where id=p_take;perform bookish_private.require_host(cid);
 if p_action='hide' then update public.bookish_takes set hidden=true where id=p_take;
 elsif p_action<>'dismiss' or p_action is null then raise exception 'Choose hide or dismiss.';end if;
 update bookish_private.reports set host_status=case when p_action='hide' then 'hidden' else 'dismissed' end where take_id=p_take;
 -- Host actions do not close the separate safety review queue.
end $$;
-- Bookmarks never make a notice, and an updated phone never hears about an anonymous take.
create or replace function public.bookish_club_notices(p_limit int default 50,p_offset int default 0) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) from (
 select n.id,n.club_id,n.kind,n.target_id,n.created_at,n.read_at from public.bookish_notifications n
 where n.user_id=auth.uid() and n.kind<>'new_take' and bookish_private.notification_visible(n.club_id,n.kind,n.target_id)
 order by n.created_at desc,n.id limit least(greatest(coalesce(p_limit,50),1),100) offset least(greatest(coalesce(p_offset,0),0),10000)) x
$$;

-- The shared shelf without anybody's words. Only the writer gets a private line back.
create or replace function public.bookish_shelf(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb:=public.bookish_library(p_club);
begin
 return r||jsonb_build_object('books',(select coalesce(jsonb_agg(x.entry||jsonb_build_object('favorite_take',null,
  'my_rating',(select jsonb_build_object('hearts',b.hearts,'take',coalesce(b.private_line,''),'private',true)
   from bookish_private.book_ratings b where b.club_id=p_club and b.book_id=x.entry->'book'->>'id' and b.user_id=auth.uid()))
  order by x.place),'[]'::jsonb) from jsonb_array_elements(r->'books') with ordinality x(entry,place)));
end $$;
-- Stars are shared as before. The line goes in its own column, so a quote saved
-- from an old phone is neither copied, changed, nor moved up the old shelf.
create or replace function public.bookish_rate_privately(p_club uuid,p_book text,p_hearts integer,p_take text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);perform bookish_private.require_terms();
 if p_hearts is null or p_hearts not between 1 and 5 then raise exception 'Choose 1 to 5 stars.';end if;
 if length(coalesce(p_take,''))>280 then raise exception 'A line can be up to 280 characters.';end if;
 if not exists(select 1 from public.bookish_club_books where club_id=p_club and book_id=p_book) then raise exception 'Choose a club book.';end if;
 insert into bookish_private.book_ratings(club_id,book_id,user_id,hearts,private_line,anonymous)
 values(p_club,p_book,auth.uid(),p_hearts,trim(coalesce(p_take,'')),true)
 on conflict(club_id,book_id,user_id) do update set hearts=excluded.hearts,private_line=excluded.private_line;
 select x into result from jsonb_array_elements(public.bookish_shelf(p_club)->'books') x where x->'book'->>'id'=p_book;
 return result;
end $$;

revoke all on function bookish_private.other_edition(uuid,text),bookish_private.can_view_bookmark(uuid) from public,anon,authenticated,service_role;
revoke all on function public.bookish_log_bookmark_page(uuid,text,int,boolean,boolean,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.bookish_log_bookmark_page(uuid,text,int,boolean,boolean,uuid,boolean) to authenticated;
revoke all on function public.bookish_bookmark_place(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_bookmark_place(uuid) to authenticated;
revoke all on function public.bookish_leave_bookmark(uuid,text,text,int,text,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_leave_bookmark(uuid,text,text,int,text,boolean,uuid) to authenticated;
revoke all on function public.bookish_bookmarks(uuid,text,uuid,int,int) from public,anon,authenticated,service_role;
grant execute on function public.bookish_bookmarks(uuid,text,uuid,int,int) to authenticated;
revoke all on function public.bookish_my_bookmarks(uuid,text,int) from public,anon,authenticated,service_role;
grant execute on function public.bookish_my_bookmarks(uuid,text,int) to authenticated;
revoke all on function public.bookish_sip_bookmark(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.bookish_sip_bookmark(uuid,boolean) to authenticated;
revoke all on function public.bookish_bookmark_action(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.bookish_bookmark_action(uuid,text,text) to authenticated;
revoke all on function public.bookish_bookmark_reports(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_bookmark_reports(uuid) to authenticated;
revoke all on function public.bookish_moderate_bookmark(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.bookish_moderate_bookmark(uuid,text) to authenticated;
revoke all on function public.bookish_club_notices(int,int) from public,anon,authenticated,service_role;
grant execute on function public.bookish_club_notices(int,int) to authenticated;
revoke all on function public.bookish_shelf(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_shelf(uuid) to authenticated;
revoke all on function public.bookish_rate_privately(uuid,text,int,text) from public,anon,authenticated,service_role;
grant execute on function public.bookish_rate_privately(uuid,text,int,text) to authenticated;
commit;
