-- SRMS — cancelled dishes. Safe to run more than once.
-- Every dish a waiter or admin cancels (or removes while editing an order) is recorded here:
-- which order, dish, quantity, price, reason, who did it and when. The dish itself is removed
-- from the order, so it never reaches the bill.

create table if not exists public.order_cancellations (
  id                 uuid primary key default gen_random_uuid(),
  restaurant_id      uuid not null references public.restaurants (id) on delete cascade,
  order_id           uuid references public.orders (id) on delete cascade,
  order_number       integer,
  table_number       integer,
  item_name          text not null,
  quantity           integer not null check (quantity > 0),
  price              numeric(12,2) not null default 0,
  was_served         boolean not null default false,
  whole_order        boolean not null default false,
  reason             text not null default '',
  cancelled_by       uuid references public.staff (id) on delete set null,
  cancelled_by_name  text not null default '',
  created_at         timestamptz not null default now()
);
create index if not exists order_cancellations_order_idx on public.order_cancellations (order_id);
create index if not exists order_cancellations_restaurant_created_idx on public.order_cancellations (restaurant_id, created_at desc);

-- Staff of the restaurant can read them; nobody writes with the public keys (the server does)
alter table public.order_cancellations enable row level security;
drop policy if exists "staff read cancellations" on public.order_cancellations;
create policy "staff read cancellations" on public.order_cancellations
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());
revoke insert, update, delete on public.order_cancellations from anon, authenticated;
grant select on public.order_cancellations to authenticated;
