-- SRMS — Order from any merged table. Safe to run more than once.
--
-- Merged tables share ONE order and ONE bill (on the main table), but captains can order from
-- any of them. Each dish remembers the table it was ordered for, so the kitchen knows where to
-- serve it; the bill lists every merged table ("Table No: 1.2 + 11.1").
--
-- order_items.table_number : table the dish is for (null = the order's own / main table)
-- bills.joined_tables      : the tables that were merged into the billed table

alter table public.order_items add column if not exists table_number integer;
alter table public.bills add column if not exists joined_tables integer[] not null default '{}';

notify pgrst, 'reload schema';

-- Check: should list joined_tables and table_number
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'order_items' and column_name = 'table_number') or (table_name = 'bills' and column_name = 'joined_tables'));
