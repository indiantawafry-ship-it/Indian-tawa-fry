-- SRMS — Merge tables for one family (Queue Manager). Safe to run more than once.
-- A big party can be given 2, 3 or more tables. The first table is the "main" one: the waiter
-- takes the order there as usual. The other tables stay "reserved" with merged_into = the main
-- table's number, and are freed automatically when the main table's order is billed or cancelled.

-- 1. A waiting guest can hold several tables
alter table public.waitlist add column if not exists table_numbers integer[] not null default '{}';
update public.waitlist set table_numbers = array[table_number]
 where table_number is not null and table_numbers = '{}';

-- 2. A table joined to another one
alter table public.restaurant_tables add column if not exists merged_into integer;

-- Any table that stops being "reserved" is no longer joined to anything
create or replace function public.restaurant_tables_clear_merge()
returns trigger language plpgsql as $$
begin
  if new.status <> 'reserved' then
    new.merged_into := null;
  end if;
  return new;
end $$;

drop trigger if exists restaurant_tables_clear_merge on public.restaurant_tables;
create trigger restaurant_tables_clear_merge before update on public.restaurant_tables
  for each row execute function public.restaurant_tables_clear_merge();

-- When the main table's order closes (billed or cancelled), free the tables joined to it
create or replace function public.restaurant_tables_release_merged()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.current_order_id is not null and new.current_order_id is null then
    update public.restaurant_tables
       set status = 'available'
     where restaurant_id = new.restaurant_id
       and merged_into = new.table_number
       and status = 'reserved'
       and current_order_id is null;
  end if;
  return null;
end $$;

drop trigger if exists restaurant_tables_release_merged on public.restaurant_tables;
create trigger restaurant_tables_release_merged after update of current_order_id on public.restaurant_tables
  for each row execute function public.restaurant_tables_release_merged();
