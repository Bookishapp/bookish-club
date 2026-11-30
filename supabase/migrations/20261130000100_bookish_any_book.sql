-- File only. Register outside books before using existing club and vote RPCs.
begin;
set local lock_timeout='5s';
create or replace function public.bookish_register_book(p_club uuid,p_book jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare bid text; work text; result text; title text; author text; pages integer; year integer; cover bigint;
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
 -- Existing shared metadata wins. Clients cannot overwrite curated books or another club's pick.
 select b.id into result from public.bookish_books b where b.id=bid or (work is not null and b.ol_work_id=work)
 order by (b.id=bid) desc limit 1;
 if result is not null then return result;end if;
 insert into public.bookish_books(id,ol_work_id,title,authors,pages,first_year,cover_id,moods,cover_style)
 values(bid,work,title,array[author],pages,year,cover,'{}','{"cb":"#e8e4db","ci":"#343b36","m":"book"}'::jsonb)
 on conflict do nothing;
 select b.id into result from public.bookish_books b where b.id=bid or (work is not null and b.ol_work_id=work)
 order by (b.id=bid) desc limit 1;
 return result;
end $$;
revoke all on function public.bookish_register_book(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.bookish_register_book(uuid,jsonb) to authenticated;
commit;
