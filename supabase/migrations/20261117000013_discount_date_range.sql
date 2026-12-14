-- SRMS — Discount offers run over a date range (From – To, both days included). Safe to run more than once.
-- discount_days.day is the first day ("From"), end_day the last day ("To").

alter table public.discount_days add column if not exists end_day date;
update public.discount_days set end_day = day where end_day is null;
alter table public.discount_days alter column end_day set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'discount_days_range_check') then
    alter table public.discount_days add constraint discount_days_range_check check (end_day >= day);
  end if;
end $$;

create index if not exists discount_days_range_idx on public.discount_days (restaurant_id, day, end_day);

notify pgrst, 'reload schema';

-- Check: should show the end_day column
select column_name from information_schema.columns where table_name = 'discount_days' and column_name = 'end_day';
