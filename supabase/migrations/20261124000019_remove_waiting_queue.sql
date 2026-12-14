-- SRMS — Remove the Waiting Queue completely. Safe to run more than once.
-- (A backup of the old queue entries and the Queue Manager login was saved to
--  backups/queue-removal-2026-11-24 before this was run.)

-- 1. Delete the Queue Manager login(s): the sign-in account and, with it, the staff profile
delete from auth.users
 where id in (select id from public.staff where role = 'queue_manager');
delete from public.staff where role = 'queue_manager';

-- 2. Staff roles: admin, manager, waiter, kitchen (no more queue_manager)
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
    add constraint staff_role_check check (role in ('admin', 'manager', 'waiter', 'kitchen'));
end $$;

-- 3. The waiting list table (and its policies, trigger and indexes with it)
drop table if exists public.waitlist;

notify pgrst, 'reload schema';

-- Check: staff roles left, and the waitlist table is gone (should show 0 rows for waitlist)
select role, count(*) from public.staff group by role
union all
select 'waitlist table still exists', 1 where to_regclass('public.waitlist') is not null;
