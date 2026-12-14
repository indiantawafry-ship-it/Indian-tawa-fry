-- SRMS — Bill discounts. Safe to run more than once.
--
-- 1. A bill remembers how its discount was given: 10 % or ₹100, and why (e.g. "Friend",
--    "Eid offer"). bills.discount_amount (already there) stays the rupee amount taken off the
--    food amount BEFORE GST.
-- 2. discount_days: a % discount set in Settings for a date (e.g. 15 % on Eid). On that date
--    every bill starts with this discount; the cashier can change or remove it on a bill.

alter table public.bills add column if not exists discount_type   text not null default '';
alter table public.bills add column if not exists discount_value  numeric(12,2) not null default 0;
alter table public.bills add column if not exists discount_reason text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bills_discount_type_check') then
    alter table public.bills add constraint bills_discount_type_check check (discount_type in ('', 'percent', 'amount'));
  end if;
end $$;

create table if not exists public.discount_days (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  day            date not null,
  percent        numeric(5,2) not null check (percent > 0 and percent <= 100),
  reason         text not null default '',
  created_by     uuid references public.staff (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (restaurant_id, day)
);

alter table public.discount_days enable row level security;
drop policy if exists "staff read discount days" on public.discount_days;
create policy "staff read discount days" on public.discount_days
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

notify pgrst, 'reload schema';
