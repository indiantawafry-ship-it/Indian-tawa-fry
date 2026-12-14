-- SRMS — AC / Non-AC table sections and "1.1"-style table numbers. Safe to run more than once.
--
-- Table numbers stay whole numbers inside the database (orders, bills, QR codes and the queue
-- all use them), and the app shows them in the restaurant's own style:
--   table_number 101  -> "1.1"     (block 1, table 1)
--   table_number 1102 -> "11.2"    (block 11, table 2)
--   table_number 7    -> "7"       (numbers below 100 show as they are)
-- See src/lib/tables.js.

alter table public.restaurant_tables add column if not exists section text not null default 'ac';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'restaurant_tables_section_check') then
    alter table public.restaurant_tables
      add constraint restaurant_tables_section_check check (section in ('ac', 'non_ac'));
  end if;
end $$;

notify pgrst, 'reload schema';
