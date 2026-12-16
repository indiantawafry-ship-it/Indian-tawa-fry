-- SRMS — per-dish "started cooking" for the kitchen display. Safe to run more than once.
-- A dish is New until the kitchen starts it (one dish, or the whole ticket), then Cooking,
-- then Ready (ready = true), then Served (served = true).

alter table public.order_items add column if not exists started    boolean not null default false;
alter table public.order_items add column if not exists started_at timestamptz;

-- Dishes the kitchen was already working on count as started
update public.order_items i
   set started = true, started_at = coalesce(i.ready_at, i.served_at, now())
  from public.orders o
 where o.id = i.order_id
   and not i.started
   and (i.ready or i.served or o.status not in ('pending', 'accepted'));

notify pgrst, 'reload schema';
