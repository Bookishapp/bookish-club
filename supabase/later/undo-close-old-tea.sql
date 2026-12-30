-- Undoes close-old-tea.sql. Phones that haven't updated read and post again, and
-- every old take is back where it was. Lines saved privately in between stay private.
-- Does nothing if the close step isn't in place.
begin;
set local lock_timeout='5s';
do $undo$ declare f record;begin
 if to_regclass('bookish_private.tea_close_undo') is null then return;end if;
 for f in select definition from bookish_private.tea_close_undo loop execute f.definition;end loop;
 drop table bookish_private.tea_close_undo;
end $undo$;
commit;
notify pgrst,'reload schema';
