begin;
set local lock_timeout='5s';
-- The open step, part two: club night. A phone that hasn't updated never calls any of it.
-- No grants, realtime publication, activity triggers, or joins into Club.
-- Safe to run again, including after supabase/later/undo-open.sql.
create schema if not exists bookish_night;
revoke all on schema bookish_night from public, anon, authenticated, service_role;

create table if not exists bookish_night.games (
 meeting uuid primary key,
 -- A moved date or a new book is a new bowl. Words meant for the last one never land in it.
 bowl uuid not null unique default gen_random_uuid(),
 club uuid not null, book text not null, cycle timestamptz not null,
 starts timestamptz not null, roster uuid[] not null, player uuid, phone uuid,
 opened boolean not null default false, closed boolean not null default false
);
-- Who was in the club when the date was set, whether or not there was a book yet.
create table if not exists bookish_night.rosters (
 meeting uuid primary key, club uuid not null, starts timestamptz not null, people uuid[] not null
);
create index if not exists night_due on bookish_night.games(starts) where not closed;
create table if not exists bookish_night.notes (
 meeting uuid references bookish_night.games, writer uuid references public.bookish_profiles on delete cascade,
 body text not null, primary key(meeting,writer)
);
-- A moved meeting can hand back a second take, so every return is its own row.
create table if not exists bookish_night.returns (
 id uuid primary key default gen_random_uuid(),
 meeting uuid, writer uuid references public.bookish_profiles on delete cascade,
 club uuid, body text not null
);
create index if not exists night_returns on bookish_night.returns(writer,club);
create table if not exists bookish_night.cards (
 ref uuid primary key default gen_random_uuid(), meeting uuid references bookish_night.games,
 position int, body text not null, signature text, unique(meeting,position)
);
create table if not exists bookish_night.safety (
 ref uuid primary key references bookish_night.cards on delete cascade, writer uuid not null
);
create table if not exists bookish_night.reports (
 ref uuid primary key, reporter uuid, writer uuid, evidence text, reported_at timestamptz default now()
);
-- Anonymous blocks stay out of the public member filter list.
create table if not exists bookish_night.blocks (
 viewer uuid references public.bookish_profiles on delete cascade,
 writer uuid references public.bookish_profiles on delete cascade, primary key(viewer,writer)
);
create table if not exists bookish_night.prompts(line text primary key);
-- No plot details. The bowl as a whole still requires consent.
insert into bookish_night.prompts values
 ('I would have picked this up faster if they’d left the praise off the cover.'),
 ('The first page owes the cover an apology.'),
 ('This book belongs in a coat pocket with a train ticket in it.'),
 ('I’d trade the entire back cover for one honest sentence from a bookseller.'),
 ('The best possible adaptation is a very expensive puppet show.'),
 ('I want the author’s search history more than I want a signed copy.'),
 ('This is a terrible book to lend to someone you’re trying to impress.'),
 ('I would pay extra for footnotes by the author’s mother.'),
 ('The title sounds better whispered like gossip.'),
 ('An audiobook narrated by an exhausted flight attendant would improve this.'),
 ('Give me ten minutes and a red pen. I can make the first page better.'),
 ('I like the person I am when people see me reading this in public.'),
 ('This book has no business being read under fluorescent lights.'),
 ('The group chat about this book deserves its own dust jacket.'),
 ('We should have read this in a booth at a diner at midnight.'),
 ('A coffee ring would improve this cover.'),
 ('I trust the person who gave this two stars and wrote six paragraphs.'),
 ('I’d rather hear the editor tell the story of making this book.'),
 ('This is the wrong book to take on a first vacation together.'),
 ('A really good opening line is just a socially acceptable lie.'),
 ('This book needs a map. Even if it’s just a map of my feelings.'),
 ('The author should have to sit here quietly while we discuss this.'),
 ('I’d read a version with every third adjective missing.'),
 ('This is exactly the book I’d pretend to be reading to avoid small talk.'),
 ('I want to see the cover they rejected. I bet it was better.'),
 ('I’d rather find a stranger’s grocery list in this book than a fancy bookmark.'),
 ('Nobody should be allowed to put a movie poster on this cover.'),
 ('I could sell more copies of this book with a handwritten warning.'),
 ('Put the dedication on the cover. That’s where the intrigue is.'),
 ('The best review of this book would be a voice memo sent on a long walk.')
on conflict do nothing;

create or replace function bookish_night.finish(mid uuid) returns void language plpgsql security definer set search_path='' as $$
declare g bookish_night.games;
begin
 update bookish_night.games set closed=true,phone=null,player=null
 where meeting=mid and not closed returning * into g;
 if not found then return; end if;
 -- Nothing was read aloud, so everybody's words go back to them alone. Pairs too.
 if not g.opened then
  insert into bookish_night.returns(meeting,writer,club,body)
  select mid,n.writer,g.club,n.body from bookish_night.notes n
  -- Somebody deleting their account leaves the roster first. Nothing goes back to them.
  join public.bookish_profiles p on p.id=n.writer where n.meeting=mid;
 end if;
 delete from bookish_night.notes where meeting=mid;
 delete from bookish_night.cards where meeting=mid;
 delete from bookish_night.games where meeting=mid;
end $$;

create or replace function bookish_night.expire(p_except uuid default null) returns int language plpgsql security definer set search_path='' as $$
declare mid uuid; done int:=0;
begin
 for mid in select meeting from bookish_night.games
  where not closed and starts<=clock_timestamp()-interval '4 hours' and meeting is distinct from p_except
  order by starts limit 50 for update skip locked
 loop perform bookish_night.finish(mid); done:=done+1; end loop;
 delete from bookish_night.rosters where meeting in (select meeting from bookish_night.rosters
  where starts<=clock_timestamp()-interval '4 hours' and meeting is distinct from p_except
  order by starts limit 50 for update skip locked);
 return done;
end $$;
-- Bookish has no clock of its own. Reminders run when the reminder worker claims a
-- batch, and old rate-limit rows are cleared as people sign in. Idle games are put
-- away at those same two moments. Trouble here must never stop a sign-in or a
-- reminder, so it gives up quickly, leaves a warning, and tries again next time.
create or replace function bookish_night.sweep() returns trigger language plpgsql security definer set search_path='' set lock_timeout='250ms' as $$
begin
 begin perform bookish_night.expire();
 exception when others then raise warning 'Idle club nights were not cleared: %',sqlerrm; end;
 return null;
end $$;
create or replace trigger night_sweep after insert on bookish_private.auth_attempts
 for each statement execute function bookish_night.sweep();
create or replace trigger night_sweep after update on bookish_private.meeting_reminders
 for each statement execute function bookish_night.sweep();

-- Only setting a date takes down who is in the club. Picking a book never does.
create or replace function bookish_night.set_roster(mid uuid) returns void language sql security definer set search_path='' as $$
 delete from bookish_night.rosters where meeting=mid;
 insert into bookish_night.rosters(meeting,club,starts,people)
 select m.id,m.club_id,m.starts_at,array(select user_id from public.bookish_members where club_id=m.club_id)
 from public.bookish_meetings m where m.id=mid and m.status='scheduled'
$$;
-- A bowl opens for the people taken down with the date, and nobody else.
create or replace function bookish_night.open_game(mid uuid) returns void language sql security definer set search_path='' as $$
 insert into bookish_night.games(meeting,club,book,cycle,starts,roster)
 select m.id,m.club_id,b.book_id,b.reading_started_at,m.starts_at,r.people
 from public.bookish_meetings m join bookish_night.rosters r on r.meeting=m.id and r.starts=m.starts_at join public.bookish_club_books b on b.club_id=m.club_id and b.status='reading'
 where m.id=mid and m.status='scheduled' and b.reading_started_at is not null limit 1
 on conflict(meeting) do nothing
$$;
-- A meeting from before this update has no trustworthy roster. Questions only,
-- until the host picks a new time.
create or replace function bookish_night.schedule() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  perform bookish_night.finish(old.id);
  delete from bookish_night.rosters where meeting=old.id;
 elsif tg_op='INSERT' then
  perform bookish_night.set_roster(new.id);
  perform bookish_night.open_game(new.id);
 elsif old.starts_at is distinct from new.starts_at or old.status is distinct from new.status then
  -- A new time is a new night. Takes go back to their writers, and an empty bowl
  -- opens for whoever is in the club now. Nothing moves across by itself.
  perform bookish_night.finish(old.id);
  perform bookish_night.set_roster(new.id);
  perform bookish_night.open_game(new.id);
 end if;
 return null;
end $$;
-- A date set before the book gets its bowl when the book does, for the people
-- who were there when the date was set. Joining in between means questions only.
create or replace function bookish_night.begin_book() returns trigger language plpgsql security definer set search_path='' as $$
declare mid uuid;
begin
 if new.status='reading' then
  for mid in select id from public.bookish_meetings where club_id=new.club_id and status='scheduled' and starts_at>clock_timestamp()
   loop perform bookish_night.open_game(mid); end loop;
 end if;
 return null;
end $$;
create or replace trigger night_schedule after insert or update or delete on public.bookish_meetings
 for each row execute function bookish_night.schedule();

create or replace function bookish_night.invalidate() returns trigger language plpgsql security definer set search_path='' as $$
declare mid uuid;
begin
 if tg_table_name='bookish_members' then
  for mid in select meeting from bookish_night.games where club=old.club_id and old.user_id=any(roster)
   loop perform bookish_night.finish(mid); end loop;
  -- Somebody on the list left. A new book can't bring that bowl back. A new date can.
  delete from bookish_night.rosters where club=old.club_id and old.user_id=any(people);
 elsif tg_table_name='bookish_club_books' then
  for mid in select meeting from bookish_night.games where club=old.club_id and book=old.book_id
   loop perform bookish_night.finish(mid); end loop;
 elsif tg_table_name='blocks' then
  for mid in select meeting from bookish_night.games where opened and new.viewer=any(roster) and new.writer=any(roster)
   loop perform bookish_night.finish(mid); end loop;
 else
  for mid in select meeting from bookish_night.games where opened and new.user_id=any(roster) and new.author_id=any(roster)
   loop perform bookish_night.finish(mid); end loop;
 end if;
 return null;
end $$;
create or replace trigger night_leave after delete or update of user_id,club_id on public.bookish_members
 for each row execute function bookish_night.invalidate();
create or replace trigger night_cycle after delete or update of book_id,reading_started_at,status on public.bookish_club_books
 for each row execute function bookish_night.invalidate();
-- Named to run after night_cycle has put the previous book's games away.
create or replace trigger night_open after insert or update of book_id,reading_started_at,status on public.bookish_club_books
 for each row execute function bookish_night.begin_book();
create or replace trigger night_anonymous_conflict after insert on bookish_night.blocks
 for each row execute function bookish_night.invalidate();
create or replace trigger night_conflict after insert on bookish_private.actor_blocks
 for each row execute function bookish_night.invalidate();

create or replace function bookish_night.deal(g bookish_night.games) returns void language plpgsql security definer set search_path='' as $$
declare deck text[]; i int:=0; item record; token uuid; pair boolean:=cardinality(g.roster)=2;
begin
 select array_agg(line order by gen_random_uuid()) into deck from bookish_night.prompts;
 for item in
  select n.body,n.writer,p.display_name from unnest(g.roster) r(uid)
  left join bookish_night.notes n on n.meeting=g.meeting and n.writer=r.uid
   and not exists(select 1 from bookish_private.actor_blocks b where b.author_id=r.uid and b.user_id=any(g.roster))
   and not exists(select 1 from bookish_night.blocks b where b.writer=r.uid and b.viewer=any(g.roster))
  left join public.bookish_profiles p on p.id=n.writer order by gen_random_uuid()
 loop
  i:=i+1;
  insert into bookish_night.cards(meeting,position,body,signature)
  values(g.meeting,i,coalesce(item.body,case when pair then
   (array['Would you let me choose your next read blind?','Would you trade your favorite book for a chance to read it again for the first time?'])[i]
   else deck[1+(i-1)%cardinality(deck)] end),
   case when pair then coalesce(item.display_name,'Bookish') end) returning ref into token;
  if item.writer is not null then insert into bookish_night.safety values(token,item.writer); end if;
 end loop;
 delete from bookish_night.notes where meeting=g.meeting;
 update bookish_night.games set opened=true where meeting=g.meeting;
end $$;

create or replace function public.bookish_club_night(p_club uuid,p_meeting uuid,p_action text,
 p_phone uuid default null,p_ref uuid default null,p_body text default null,p_consent boolean default false,
 p_bowl uuid default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare
 g bookish_night.games; u uuid:=auth.uid(); pair boolean; c bookish_night.cards;
 safe constant jsonb:='{"state":"safe"}'; shut constant jsonb:='{"state":"closed"}';
 moved constant jsonb:='{"state":"moved"}';
 author uuid; draft text; stamp timestamptz;
begin
 perform bookish_private.require_member(p_club);
 perform bookish_private.require_terms();
 if not bookish_private.content_visible('club',p_club) then return safe; end if;
 -- Never this meeting, which answers for itself below.
 if p_action='returns' then perform bookish_night.expire();
 elsif p_action='status' then perform bookish_night.expire(p_meeting); end if;
 if p_action='returns' then
  return jsonb_build_object('state','returns','lines',coalesce((select jsonb_agg(body)
   from bookish_night.returns where club=p_club and writer=u),'[]'::jsonb));
 end if;
 select * into g from bookish_night.games where meeting=p_meeting and club=p_club for update;
 stamp:=clock_timestamp();
 if not found or not (u=any(g.roster)) or cardinality(g.roster)<2
    or not bookish_private.content_visible('meeting',p_meeting) then
  if p_action in ('save','withdraw') then return shut; end if;
  return safe;
 end if;
 if stamp>=g.starts+interval '4 hours' or not exists(
   select 1 from public.bookish_club_books where club_id=g.club and book_id=g.book
    and status='reading' and reading_started_at=g.cycle)
  or exists(select 1 from unnest(g.roster) r(uid) where not exists(
   select 1 from public.bookish_members m join public.bookish_profiles p on p.id=m.user_id
   where m.club_id=g.club and m.user_id=r.uid and p.banned_at is null)) then
  perform bookish_night.finish(g.meeting); return shut;
 end if;
 pair:=cardinality(g.roster)=2;
 if stamp<g.starts then
  -- The game row is locked. Words written for another bowl stop here.
  if p_action in ('save','withdraw') and p_bowl is distinct from g.bowl then return moved; end if;
  if p_action='save' then
   draft:=btrim(p_body);
   if draft is null or length(draft) not between 1 and 280 or draft !~ '[^[:space:]]'
      or bookish_private.tea_verdict(p_club,draft) is distinct from 'allowed' then return '{"state":"revise"}'; end if;
   insert into bookish_night.notes values(g.meeting,u,draft)
   on conflict(meeting,writer) do update set body=excluded.body;
   return '{"state":"saved"}';
  elsif p_action='withdraw' then
   delete from bookish_night.notes where meeting=g.meeting and writer=u; return '{"state":"withdrawn"}';
  elsif p_action='status' then
   return jsonb_build_object('state','write','bowl',g.bowl,'pair',pair,'book',g.book,'starts',g.starts);
  elsif p_action='mine' then
   return jsonb_build_object('state','write','pair',pair,'body',
    (select body from bookish_night.notes where meeting=g.meeting and writer=u));
  end if;
  return safe;
 end if;
 if p_action in ('save','withdraw','mine') then return shut; end if;
 if g.player is not null and (g.player<>u or g.phone is distinct from p_phone) then return safe; end if;
 -- Questions on a different phone cannot retire an unclaimed bowl.
 if p_action='end' then
  if g.player is not null then perform bookish_night.finish(g.meeting); end if;
  return shut;
 end if;
 -- Current cycle, newest log only. Pair mode checks both without publishing either log.
 if p_phone is null or exists(select 1 from unnest(g.roster) r(uid) where (pair or r.uid=u)
   and (select l.finished and not l.did_not_finish from public.bookish_page_log l
    where l.club_id=g.club and l.book_id=g.book and l.user_id=r.uid and l.logged_at>=g.cycle
    order by l.logged_at desc,l.id desc limit 1) is not true) then return safe; end if;
 if p_action='status' then return jsonb_build_object('state','ready','bowl',g.bowl,'pair',pair,'book',g.book,'starts',g.starts); end if;
 if p_action not in ('draw','next','report','block','check') or p_action is null or p_consent is not true then return safe; end if;
 if p_action='draw' and p_bowl is distinct from g.bowl then return moved; end if;
 if not g.opened then
  if p_action<>'draw' then return safe; end if;
  update bookish_night.games set player=u,phone=p_phone where meeting=g.meeting;
  perform bookish_night.deal(g);
 end if;
 if p_action='check' then return '{"state":"playing"}'; end if;
 select * into c from bookish_night.cards where meeting=g.meeting order by position limit 1;
 if p_action<>'draw' then
  if c.ref is null or c.ref is distinct from p_ref then return safe; end if;
  select writer into author from bookish_night.safety where ref=c.ref;
  if p_action='report' then
   insert into bookish_night.reports(ref,reporter,writer,evidence) values(c.ref,u,author,c.body);
  elsif p_action='block' then
   if author is not null and author<>u then
    insert into bookish_night.blocks values(u,author) on conflict do nothing;
   end if;
   perform bookish_night.finish(g.meeting); return safe;
  end if;
  delete from bookish_night.cards where ref=c.ref;
  select * into c from bookish_night.cards where meeting=g.meeting order by position limit 1;
 end if;
 if c.ref is null then return '{"state":"hands"}'; end if;
 return jsonb_strip_nulls(jsonb_build_object('state','card','body',c.body,'ref',c.ref,'signature',c.signature));
end $$;

alter table bookish_night.games enable row level security;
alter table bookish_night.rosters enable row level security;
alter table bookish_night.cards enable row level security;
alter table bookish_night.notes enable row level security;
alter table bookish_night.safety enable row level security;
alter table bookish_night.blocks enable row level security;
alter table bookish_night.reports enable row level security;
alter table bookish_night.returns enable row level security;
alter table bookish_night.prompts enable row level security;
-- Turn everything back on after an undo, and put away any night whose date or people changed meanwhile.
alter table public.bookish_meetings enable trigger night_schedule;
alter table public.bookish_members enable trigger night_leave;
alter table public.bookish_club_books enable trigger night_cycle;
alter table public.bookish_club_books enable trigger night_open;
alter table bookish_private.actor_blocks enable trigger night_conflict;
alter table bookish_private.auth_attempts enable trigger night_sweep;
alter table bookish_private.meeting_reminders enable trigger night_sweep;
delete from bookish_night.rosters r where not exists(
 select 1 from public.bookish_meetings m where m.id=r.meeting and m.status='scheduled' and m.starts_at=r.starts)
 or exists(select 1 from unnest(r.people) p(uid) where not exists(
  select 1 from public.bookish_members m where m.club_id=r.club and m.user_id=p.uid));
select bookish_night.finish(g.meeting) from bookish_night.games g where not exists(
 select 1 from bookish_night.rosters r where r.meeting=g.meeting and r.starts=g.starts);
revoke all on all tables in schema bookish_night from public,anon,authenticated,service_role;
revoke all on all functions in schema bookish_night from public,anon,authenticated,service_role;
revoke all on function public.bookish_club_night(uuid,uuid,text,uuid,uuid,text,boolean,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bookish_club_night(uuid,uuid,text,uuid,uuid,text,boolean,uuid) to authenticated;
commit;
notify pgrst,'reload schema';
