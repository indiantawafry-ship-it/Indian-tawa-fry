-- SRMS — Queue Manager: the waiting list at the door. Safe to run more than once.
-- A "queue_manager" login (e.g. the host holding a tablet at the entrance) adds waiting guests
-- (name, phone, party size), calls / WhatsApps them when a table frees up, and sees every
-- table's live status. Admin, manager and waiters can open the queue too.

-- 1. staff.role may now be 'queue_manager'
do $$
declare
  c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.staff'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.staff drop constraint %I', c);
  end loop;
  alter table public.staff
    add constraint staff_role_check check (role in ('admin', 'manager', 'waiter', 'kitchen', 'queue_manager'));
end $$;

-- 2. The waiting list
create table if not exists public.waitlist (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  token_number   integer not null,                       -- restarts at 1 every day
  name           text not null,
  phone          text not null default '',               -- 10-digit Indian mobile number
  party_size     integer not null default 2 check (party_size between 1 and 50),
  notes          text not null default '',
  status         text not null default 'waiting'
                 check (status in ('waiting', 'called', 'seated', 'cancelled', 'no_show')),
  table_number   integer,                                -- table offered / given to the guest
  called_at      timestamptz,
  seated_at      timestamptz,
  closed_at      timestamptz,                            -- seated, cancelled or no-show
  created_by     uuid references public.staff (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists waitlist_restaurant_created_idx on public.waitlist (restaurant_id, created_at desc);
create index if not exists waitlist_restaurant_status_idx on public.waitlist (restaurant_id, status);

drop trigger if exists waitlist_updated_at on public.waitlist;
create trigger waitlist_updated_at before update on public.waitlist
  for each row execute function public.set_updated_at();

-- 3. Row Level Security: read-only for staff who work the floor; all writes go through the API
alter table public.waitlist enable row level security;

drop policy if exists "floor staff read waitlist" on public.waitlist;
create policy "floor staff read waitlist" on public.waitlist
  for select to authenticated using (
    restaurant_id = public.current_staff_restaurant_id()
    and public.current_staff_role() in ('admin', 'manager', 'waiter', 'queue_manager')
  );
