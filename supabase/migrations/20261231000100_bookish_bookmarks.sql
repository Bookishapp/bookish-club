-- Preserve legacy anonymous content, author mappings, and restricted safety evidence.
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
drop trigger if exists bookish_notify_take on bookish_private.take_authors;

-- An old phone cannot consent to a signature. Keep its RPC shape and fail explicitly.
create or replace function public.bookish_create_take(p_club uuid,p_book text,p_body text,p_page int default null,p_dnf boolean default false,p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 raise exception 'Update Bookish to leave a bookmark under your name.';
end $$;

create or replace function public.bookish_post_take(p_club uuid,p_book text,p_body text,p_signed boolean default false,p_page int default 0,p_chapter int default null,p_parent uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 raise exception 'Update Bookish to replace anonymous takes with signed bookmarks.';
end $$;

-- Edition is a private reader choice for this cycle. Legacy progress updates
-- have no edition field, so retain the most recent explicit choice.
create or replace function bookish_private.other_edition(p_club uuid,p_book text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select l.different_edition from public.bookish_page_log l
 join public.bookish_club_books cb using(club_id,book_id)
 where l.club_id=p_club and l.book_id=p_book and l.user_id=auth.uid()
 and l.logged_at>=cb.reading_started_at and l.different_edition is not null
 order by l.logged_at desc,l.id desc limit 1),false)
$$;
revoke all on function bookish_private.other_edition(uuid,text) from public,anon,authenticated,service_role;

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
create or replace function public.bookish_reading_together(p_club uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;begin
 perform bookish_private.require_member(p_club);
 select jsonb_build_object('book',to_jsonb(b)||jsonb_build_object('cover_url',bookish_private.cover_url(b.cover_id)),'different_edition',bookish_private.other_edition(p_club,cb.book_id),'my_page',coalesce(own.page,0),'my_finished',coalesce(own.finished,false),'my_did_not_finish',coalesce(own.did_not_finish,false),
 'sharing',(select race_visible from public.bookish_members where club_id=p_club and user_id=auth.uid()),
 'meeting_mark',(select stop_page from public.bookish_meetings where club_id=p_club and status='scheduled' and starts_at>now() and bookish_private.content_visible('meeting',id) order by starts_at,id limit 1),
 'members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'display_name',p.display_name,'page',coalesce(l.page,0),'finished',coalesce(l.finished,false)) order by m.joined_at,m.user_id),'[]'::jsonb)
 from public.bookish_members m join public.bookish_profiles p on p.id=m.user_id
 left join lateral(select l.page,l.finished from public.bookish_page_log l where l.club_id=p_club and l.book_id=cb.book_id and l.user_id=m.user_id and l.logged_at>=cb.reading_started_at order by l.logged_at desc,l.id desc limit 1) l on true
 where m.club_id=p_club and m.race_visible and p.banned_at is null and bookish_private.content_visible('member',m.user_id))) into result
 from public.bookish_club_books cb join public.bookish_books b on b.id=cb.book_id
 left join lateral(select l.page,l.finished,l.did_not_finish from public.bookish_page_log l where l.club_id=p_club and l.book_id=cb.book_id and l.user_id=auth.uid() and l.logged_at>=cb.reading_started_at order by l.logged_at desc,l.id desc limit 1) own on true
 where cb.club_id=p_club and cb.status='reading';
 return coalesce(result,jsonb_build_object('book',null,'members','[]'::jsonb));end $$;
create or replace function bookish_private.filter_take() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform bookish_private.require_member(new.club_id);perform bookish_private.require_terms();
 if length(trim(new.body)) not between 1 and 280 then raise exception 'A take needs 1 to 280 characters.';end if;
 if bookish_private.tea_verdict(new.club_id,new.body)<>'allowed' then raise exception 'Spill about the book, never personal information or the club.';end if;
 if new.anonymous or nullif(trim(new.signed_name),'') is null then raise exception 'A bookmark needs a signature.';end if;
 return new;
end $$;

-- A chain must terminate at a real root. Check the latest log, never a
-- historical maximum, even for hosts, the author, and direct child requests.
create or replace function bookish_private.can_view_take(p_take uuid) returns boolean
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
   or not bookish_private.content_visible('member',p.id)
   or progress.page is null or (not progress.finished and
     (progress.page<c.spoiler_page or c.did_not_finish or c.finish_only
      or bookish_private.other_edition(c.club_id,c.book_id)))
   or exists(select 1 from bookish_private.hidden_takes h where h.take_id=c.id and h.user_id=auth.uid())
   or exists(select 1 from bookish_private.actor_blocks ab where ab.user_id=auth.uid() and ab.author_id=a.author_id)
   or exists(select 1 from bookish_private.blocks b where b.user_id=auth.uid() and b.take_id=c.id)
 )
$$;
create or replace function bookish_private.can_unseal(p_take uuid) returns boolean language sql stable security definer set search_path='' as $$
 select bookish_private.can_view_take(p_take)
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
  if parent.club_id is distinct from p_club or parent.book_id is distinct from p_book or not bookish_private.can_interact(p_parent) then raise exception 'This conversation is unavailable or sealed.';end if;
  with recursive chain as(select id,parent_id,1 d from public.bookish_takes where id=p_parent union all select t.id,t.parent_id,c.d+1 from public.bookish_takes t join chain c on t.id=c.parent_id where c.d<=10) select max(d) into depth from chain;
  if depth>=10 then raise exception 'Start a fresh take.';end if;
 end if;
 insert into bookish_private.tea_post_events(author_id) values(auth.uid());
 insert into public.bookish_takes(club_id,book_id,body,spoiler_page,anonymous,signed_name,finish_only,parent_id)
 values(p_club,p_book,trim(p_body),p_page,false,signature,coalesce(p_different,true) or bookish_private.other_edition(p_club,p_book),p_parent) returning id into tid;
 insert into bookish_private.take_authors values(tid,auth.uid());
 return jsonb_build_object('id',tid,'status','posted');
end $$;
create or replace function public.bookish_tea_feed(p_club uuid,p_book text,p_parent uuid default null,p_limit int default 30,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result from (
 select t.id,t.parent_id,t.body,t.signed_name,
 case when t.did_not_finish then null else t.spoiler_page end page,t.did_not_finish,
 false sealed,
 (select count(*) from public.bookish_take_reactions r where r.take_id=t.id) sips,
 exists(select 1 from public.bookish_take_reactions r where r.take_id=t.id and r.user_id=auth.uid()) sipped,
 (select count(*) from public.bookish_takes r where r.parent_id=t.id and bookish_private.can_view_take(r.id)) reply_count,t.created_at
 from public.bookish_takes t where t.club_id=p_club and t.book_id=p_book and t.parent_id is not distinct from p_parent and bookish_private.can_view_take(t.id)
 order by t.created_at desc,t.id limit least(greatest(coalesce(p_limit,30),1),100) offset least(greatest(coalesce(p_offset,0),0),10000)
 ) x;return result;
end $$;
create or replace function public.bookish_tea(p_club uuid,p_book text,p_parent uuid default null,p_limit int default 30,p_offset int default 0)
returns table(id uuid,parent_id uuid,body text,anonymous boolean,signed_name text,spoiler_page int,spoiler_chapter int,sealed boolean,mine boolean,reactions jsonb,my_reaction text,reply_count bigint,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select x.id,x.parent_id,x.body,false,x.signed_name,x.page,null::int,x.sealed,false,jsonb_build_object('sip',x.sips),case when x.sipped then 'sip' end,x.reply_count,x.created_at
 from jsonb_to_recordset(public.bookish_tea_feed(p_club,p_book,p_parent,p_limit,p_offset)) x(id uuid,parent_id uuid,body text,signed_name text,page int,sealed boolean,sips bigint,sipped boolean,reply_count bigint,created_at timestamptz)
$$;

create or replace function public.bookish_my_bookmarks(p_club_id uuid,p_book_id text,p_limit int)
returns table(id uuid,page int,body text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select t.id,t.spoiler_page,t.body,t.created_at
 from public.bookish_takes t join bookish_private.take_authors a on t.id=a.take_id
 where t.club_id=p_club_id and t.book_id=p_book_id and a.author_id=auth.uid()
 and t.parent_id is null and bookish_private.can_view_take(t.id)
 order by t.spoiler_page,t.created_at,t.id limit least(100,greatest(0,coalesce(p_limit,30)))
$$;

-- Reports, links, and alerts cannot disclose dormant threads.
create or replace function bookish_private.notification_visible(p_club uuid,p_kind text,p_target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select bookish_private.is_member(p_club) and bookish_private.content_visible('club',p_club) and case p_kind
 when 'new_take' then false
 when 'vote_opened' then exists(select 1 from public.bookish_votes where id=p_target and club_id=p_club and bookish_private.content_visible('vote',id))
 when 'meeting_reminder' then exists(select 1 from public.bookish_meetings where id=p_target and club_id=p_club and status='scheduled' and starts_at>now() and bookish_private.content_visible('meeting',id))
 when 'join_request' then bookish_private.is_host(p_club) and exists(select 1 from public.bookish_join_requests where id=p_target and club_id=p_club and status='pending' and bookish_private.content_visible('request',id) and bookish_private.content_visible('member',user_id))
 else false end
$$;
create or replace function public.bookish_message_card(p_kind text,p_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v public.bookish_votes;m jsonb;begin
 if p_kind='take' then
  raise exception 'This conversation is unavailable.';
 elsif p_kind='vote' then
  select * into v from public.bookish_votes where id=p_id;perform bookish_private.require_member(v.club_id);
  if not bookish_private.content_visible('vote',v.id) then raise exception 'This vote is unavailable.';end if;
  return jsonb_build_object('kind','vote','id',v.id,'status',v.status,'closes_at',v.closes_at,'options',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.bookish_vote_tally(v.id) x));
 elsif p_kind='meeting' then
  m:=public.bookish_meeting_detail(p_id);
  return jsonb_build_object('kind','meeting','id',m->'id','title',m->'title','starts_at',m->'starts_at','status',m->'status','counts',m->'counts','open_items',(select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'label',i.label)),'[]'::jsonb) from public.bookish_bring_items i where i.meeting_id=p_id and i.claimed_by is null));
 end if;raise exception 'Choose a card kind.';end $$;
create or replace function public.bookish_take_action(p_take uuid,p_action text,p_reason text default null) returns void language plpgsql security definer set search_path='' as $$
declare author uuid; cid uuid;
begin
 if not bookish_private.can_view_take(p_take) then raise exception 'This conversation is unavailable.';end if;
 select a.author_id,t.club_id into author,cid from public.bookish_takes t join bookish_private.take_authors a on a.take_id=t.id where t.id=p_take;
 perform bookish_private.require_member(cid);
 if p_action='delete' and author=auth.uid() then delete from public.bookish_takes where id=p_take; return; end if;
 if p_action='block' then
  if author=auth.uid() then raise exception 'This is one of your own lovely takes.'; end if;
  insert into bookish_private.blocks values(auth.uid(),p_take) on conflict do nothing;
  insert into bookish_private.actor_blocks values(auth.uid(),author) on conflict do nothing;
  insert into bookish_private.hidden_takes values(auth.uid(),p_take) on conflict do nothing;
  delete from public.bookish_take_reactions where take_id=p_take and user_id=auth.uid();
 elsif p_action='hide' then insert into bookish_private.hidden_takes values(auth.uid(),p_take) on conflict do nothing;
 elsif p_action='report' then
  insert into bookish_private.reports(take_id,reporter_id,reason) values(p_take,auth.uid(),p_reason) on conflict do nothing;
  insert into bookish_private.hidden_takes values(auth.uid(),p_take) on conflict do nothing;
 else raise exception 'Choose report, hide, block or delete.'; end if;
end $$;
create or replace function public.bookish_host_reports(p_club uuid) returns table(report_id uuid,take_id uuid,body text,reason text,due_at timestamptz,host_status text,review_status text) language plpgsql stable security definer set search_path='' as $$
begin perform bookish_private.require_host(p_club);
 return query select r.id,t.id,t.body,r.reason,r.due_at,r.host_status,r.review_status from bookish_private.reports r join public.bookish_takes t on t.id=r.take_id where t.club_id=p_club and r.host_status='pending' and bookish_private.can_view_take(t.id) order by r.created_at limit 100;
end $$;
create or replace function public.bookish_moderate_take(p_take uuid,p_action text) returns void language plpgsql security definer set search_path='' as $$
declare cid uuid; begin
 if not bookish_private.can_view_take(p_take) then raise exception 'This conversation is unavailable.';end if;
 select club_id into cid from public.bookish_takes where id=p_take; perform bookish_private.require_host(cid);
 if p_action='hide' then update public.bookish_takes set hidden=true where id=p_take;
 elsif p_action<>'dismiss' or p_action is null then raise exception 'Choose hide or dismiss.'; end if;
 update bookish_private.reports set host_status=case when p_action='hide' then 'hidden' else 'dismissed' end where take_id=p_take;
 -- Host actions do not close the separate safety review queue.
end $$;
create or replace function public.bookish_my_content_filters() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',h.kind,'id',h.target_id)),'[]'::jsonb) from bookish_private.content_hides h where h.kind not in ('rating','take') and h.user_id=auth.uid() and bookish_private.active_user()
$$;

-- The archived rating text and attribution are never overwritten or copied.
-- Keep old wire keys for compatibility. Only the writer gets a private line.
create or replace function public.bookish_library(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);
 select jsonb_build_object('club',jsonb_build_object('id',c.id,'name',c.name,'created_at',c.created_at),'books',coalesce((
 select jsonb_agg(jsonb_build_object('book',bookish_private.library_book(cb.book_id),'status',cb.status,
 'started_at',cb.started_at,'finished_at',cb.finished_at,'mean_hearts',agg.mean_hearts,'rated_count',agg.rated_count,
 'member_count',(select count(*) from public.bookish_members m join public.bookish_profiles p on p.id=m.user_id where m.club_id=p_club and p.banned_at is null),
 'my_rating',(select jsonb_build_object('hearts',r.hearts,'take',coalesce(r.private_line,''),'anonymous',true,'private',true) from bookish_private.book_ratings r where r.club_id=p_club and r.book_id=cb.book_id and r.user_id=auth.uid()),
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
create or replace function public.bookish_rate_book(p_club uuid,p_book text,p_hearts integer,p_take text,p_anonymous boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);perform bookish_private.require_terms();
 if p_hearts is null or p_hearts not between 1 and 5 then raise exception 'Choose 1 to 5 hearts.';end if;
 if p_anonymous is null then raise exception 'Choose a rating attribution.';end if;
 if length(coalesce(p_take,''))>280 then raise exception 'A take can be up to 280 characters.';end if;
 if not exists(select 1 from public.bookish_club_books where club_id=p_club and book_id=p_book) then raise exception 'Choose a club book.';end if;
 if nullif(trim(p_take),'') is not null and bookish_private.tea_verdict(p_club,p_take)<>'allowed' then raise exception 'Share about the book, never personal information or the club.';end if;
 insert into bookish_private.book_ratings(club_id,book_id,user_id,hearts,private_line,anonymous)
 values(p_club,p_book,auth.uid(),p_hearts,trim(coalesce(p_take,'')),true)
 on conflict(club_id,book_id,user_id) do update set hearts=excluded.hearts,
 private_line=excluded.private_line,updated_at=clock_timestamp();
 select x into result from jsonb_array_elements(public.bookish_library(p_club)->'books') x where x->'book'->>'id'=p_book;
 return result;
end $$;

create or replace function public.bookish_rate_privately(p_club uuid,p_book text,p_hearts integer,p_take text)
returns jsonb language sql security definer set search_path='' as $$
 select public.bookish_rate_book(p_club,p_book,p_hearts,p_take,true)
$$;
create or replace function public.bookish_rating_action(p_rating uuid,p_action text,p_reason text default null) returns void
language plpgsql security definer set search_path='' as $$
begin raise exception 'This take is unavailable.';end $$;
revoke all on function public.bookish_rate_privately(uuid,text,int,text) from public,anon,authenticated,service_role;
grant execute on function public.bookish_rate_privately(uuid,text,int,text) to authenticated;
revoke all on function public.bookish_leave_bookmark(uuid,text,text,int,text,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_leave_bookmark(uuid,text,text,int,text,boolean,uuid) to authenticated;
revoke all on function public.bookish_my_bookmarks(uuid,text,int) from public,anon,authenticated,service_role;
grant execute on function public.bookish_my_bookmarks(uuid,text,int) to authenticated;
revoke all on function public.bookish_log_bookmark_page(uuid,text,int,boolean,boolean,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.bookish_log_bookmark_page(uuid,text,int,boolean,boolean,uuid,boolean) to authenticated;
commit;
