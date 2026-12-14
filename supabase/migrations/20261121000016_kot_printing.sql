-- SRMS — Kitchen KOT printing. Safe to run more than once.
--
-- The POS saves a KOT job whenever food is sent to the kitchen (new order, added dishes,
-- cancelled dishes, reprint, test). The print program on the manager PC (print-agent/) fetches
-- the jobs with its print key and sends them to the kitchen's network thermal printer.

create table if not exists public.kot_jobs (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  order_id       uuid references public.orders (id) on delete set null,
  order_number   integer,
  kind           text not null check (kind in ('new', 'additional', 'cancelled', 'reprint', 'test')),
  -- What to print: tables, order no, captain, time, dishes (name, qty, notes, for-table)
  payload        jsonb not null,
  -- waiting -> printing (handed to the print program) -> printed; a failed try goes back to waiting
  status         text not null default 'waiting' check (status in ('waiting', 'printing', 'printed')),
  attempts       integer not null default 0,
  last_error     text not null default '',
  claimed_at     timestamptz,
  printed_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists kot_jobs_queue_idx on public.kot_jobs (restaurant_id, status, created_at);
create index if not exists kot_jobs_order_idx on public.kot_jobs (order_id, created_at);

alter table public.kot_jobs enable row level security;
drop policy if exists "staff read kot jobs" on public.kot_jobs;
create policy "staff read kot jobs" on public.kot_jobs
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

-- Printer settings (Settings → Kitchen Printer) and the print program's key / last contact
alter table public.restaurants add column if not exists printer_ip           text not null default '';
alter table public.restaurants add column if not exists printer_port         integer not null default 9100;
alter table public.restaurants add column if not exists printer_width        integer not null default 80;
alter table public.restaurants add column if not exists kot_copies           integer not null default 1;
alter table public.restaurants add column if not exists kot_print_cancelled  boolean not null default true;
alter table public.restaurants add column if not exists print_agent_key_hash text not null default '';
alter table public.restaurants add column if not exists print_agent_seen_at  timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'restaurants_printer_width_check') then
    alter table public.restaurants add constraint restaurants_printer_width_check check (printer_width in (58, 80));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'restaurants_kot_copies_check') then
    alter table public.restaurants add constraint restaurants_kot_copies_check check (kot_copies between 1 and 5);
  end if;
end $$;

-- Hands the oldest waiting KOTs to the print program, each one only once (two programs running
-- at the same time never print the same KOT). A KOT stuck in "printing" for 2 minutes (the
-- program was closed mid-print) is handed out again.
create or replace function public.claim_kot_jobs(p_restaurant_id uuid, p_limit integer)
returns setof public.kot_jobs language sql volatile security definer set search_path = public as $$
  update public.kot_jobs j
     set status = 'printing', claimed_at = now()
   where j.id in (
     select id from public.kot_jobs
      where restaurant_id = p_restaurant_id
        and (status = 'waiting' or (status = 'printing' and claimed_at < now() - interval '2 minutes'))
      order by created_at
      limit greatest(1, least(p_limit, 20))
      for update skip locked
   )
  returning j.*;
$$;

revoke all on function public.claim_kot_jobs(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_kot_jobs(uuid, integer) to service_role;

notify pgrst, 'reload schema';

-- Check: should list kot_jobs and printer_ip
select 'kot_jobs' as name where to_regclass('public.kot_jobs') is not null
union all
select column_name from information_schema.columns where table_name = 'restaurants' and column_name = 'printer_ip';
