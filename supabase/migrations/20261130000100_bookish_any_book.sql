-- File only. Register outside books before using existing club and vote RPCs.
begin;
set local lock_timeout='5s';
-- A private daily counter counts successful inserts across every club the user hosts.
create table if not exists bookish_private.book_registration_daily (
 user_id uuid not null references auth.users(id) on delete cascade,
 day date not null,
 new_books integer not null default 0 check(new_books between 0 and 50),
 primary key(user_id,day)
);
alter table bookish_private.book_registration_daily enable row level security;
revoke all on table bookish_private.book_registration_daily from public,anon,authenticated,service_role;
-- RLS on club references also checks that the reader is an active member.
alter policy books_read on public.bookish_books using (
 bookish_private.active_user() and (
  id not like 'manual-%'
  or exists(select 1 from public.bookish_club_books cb where cb.book_id=bookish_books.id and bookish_private.is_member(cb.club_id))
  or exists(select 1 from public.bookish_vote_options vo where vo.book_id=bookish_books.id and bookish_private.is_member(vo.club_id))
 )
);
create or replace function public.bookish_register_book(p_club uuid,p_book jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare bid text; work text; result text; title text; author text; pages integer; year integer; cover bigint; inserted integer; today date:=(now() at time zone 'UTC')::date;
begin
 perform bookish_private.require_host(p_club);
 perform bookish_private.require_terms();
 if jsonb_typeof(p_book) is distinct from 'object' then raise exception 'Choose valid book metadata.';end if;
 bid:=p_book->>'id';work:=nullif(p_book->>'ol','');title:=trim(p_book->>'t');author:=trim(p_book->>'a');
 if bid is null or not (bid ~ '^OL[0-9]+W$' or bid ~ '^manual-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 or (bid ~ '^OL' and work is distinct from bid) or (bid ~ '^manual-' and work is not null)
 then raise exception 'Choose valid book metadata.';end if;
 if jsonb_typeof(p_book->'t') is distinct from 'string' or title='' or length(title)>500
 or jsonb_typeof(p_book->'a') is distinct from 'string' or author='' or length(author)>500
 then raise exception 'Enter a book title and an author, up to 500 characters each.';end if;
 begin
  pages:=(p_book->>'p')::integer;year:=(p_book->>'year')::integer;cover:=(p_book->>'c')::bigint;
 exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Choose valid book metadata.';end;
 if pages<=0 or cover<=0 or year<=0 then raise exception 'Choose valid book pages, year, and cover metadata.';end if;
 -- Serialize registrations by user, including requests for different clubs and books.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,1130));
 -- Existing shared metadata wins. Clients cannot overwrite curated books or another club's pick.
 select b.id into result from public.bookish_books b where b.id=bid or (work is not null and b.ol_work_id=work)
 order by (b.id=bid) desc limit 1;
 if result is not null then return result;end if;
 if coalesce((select d.new_books from bookish_private.book_registration_daily d where d.user_id=auth.uid() and d.day=today),0)>=50
 then raise exception 'You can add up to 50 new books per day. Try again tomorrow.';end if;
 insert into public.bookish_books(id,ol_work_id,title,authors,pages,first_year,cover_id,moods,cover_style)
 values(bid,work,title,array[author],pages,year,cover,'{}','{"cb":"#e8e4db","ci":"#343b36","m":"book"}'::jsonb)
 on conflict do nothing;
 get diagnostics inserted=row_count;
 if inserted=1 then
  insert into bookish_private.book_registration_daily as d(user_id,day,new_books) values(auth.uid(),today,1)
  on conflict(user_id,day) do update set new_books=d.new_books+1;
 end if;
 select b.id into result from public.bookish_books b where b.id=bid or (work is not null and b.ol_work_id=work)
 order by (b.id=bid) desc limit 1;
 return result;
end $$;
revoke all on function public.bookish_register_book(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.bookish_register_book(uuid,jsonb) to authenticated;
-- Outside titles are display metadata, never cross-club recommendation evidence.
create or replace function public.bookish_recommendations(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform bookish_private.require_member(p_club);
 with club_ratings as (
 select r.club_id,r.book_id,avg(r.hearts) mean_hearts
 from bookish_private.book_ratings r
 join public.bookish_members m on m.club_id=r.club_id and m.user_id=r.user_id and m.ratings_public
 join public.bookish_profiles p on p.id=r.user_id and p.banned_at is null
 join public.bookish_club_books cb on cb.club_id=r.club_id and cb.book_id=r.book_id and cb.status='finished'
 where r.book_id !~ '^(OL[0-9]+W|manual-)'
 group by r.club_id,r.book_id having count(*)>=5
 ), loved as (
 select cr.book_id from club_ratings cr where cr.club_id=p_club and cr.mean_hearts>=4
 ), evidence as (
 select candidate.book_id,l.book_id because_book,count(distinct a.id)::int clubs,round(avg(candidate.mean_hearts),1) mean_hearts
 from loved l join club_ratings shared on shared.book_id=l.book_id and shared.mean_hearts>=4
 join public.bookish_active_clubs a on a.id=shared.club_id and a.id<>p_club
 join club_ratings candidate on candidate.club_id=a.id and candidate.book_id<>l.book_id and candidate.mean_hearts>=4
 where not exists(select 1 from public.bookish_club_books mine where mine.club_id=p_club and mine.book_id=candidate.book_id)
 and not exists(select 1 from public.bookish_members theirs join public.bookish_members mine on mine.user_id=theirs.user_id where theirs.club_id=a.id and mine.club_id=p_club)
 group by candidate.book_id,l.book_id having count(distinct a.id)>=public.bookish_privacy_floor()
 ), chosen as (
 select distinct on(e.book_id) e.* from evidence e order by e.book_id,e.clubs desc,e.because_book
 ), limited as (
 select * from chosen order by clubs desc,mean_hearts desc,book_id limit 12
 )
 select coalesce(jsonb_agg(jsonb_build_object('book',bookish_private.library_book(e.book_id),
 'because_book',jsonb_build_object('id',b.id,'title',b.title),'mean_hearts',e.mean_hearts,'clubs',e.clubs)
 order by e.clubs desc,e.mean_hearts desc,e.book_id),'[]'::jsonb) into result
 from limited e join public.bookish_books b on b.id=e.because_book;
 return result;
end $$;
commit;
