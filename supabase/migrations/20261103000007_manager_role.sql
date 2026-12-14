-- SRMS — "manager" role. Safe to run more than once.
-- A manager has everything the admin has (tables, takeaway, menu, orders, billing, customers,
-- loyalty rules, waiter and kitchen views) except Reports, Staff and Settings.

-- 1. staff.role may now be 'manager'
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

-- 2. Read access (the staff list stays admin-only; a manager reads their own row)
drop policy if exists "admin and waiter read customers" on public.customers;
create policy "admin and waiter read customers" on public.customers
  for select to authenticated using (
    restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() in ('admin', 'manager', 'waiter')
  );

drop policy if exists "admin and waiter read customer rewards" on public.customer_rewards;
create policy "admin and waiter read customer rewards" on public.customer_rewards
  for select to authenticated using (
    public.current_staff_role() in ('admin', 'manager', 'waiter')
    and exists (select 1 from public.customers c where c.id = customer_id and c.restaurant_id = public.current_staff_restaurant_id())
  );

drop policy if exists "admin and waiter read customer orders" on public.customer_orders;
create policy "admin and waiter read customer orders" on public.customer_orders
  for select to authenticated using (
    public.current_staff_role() in ('admin', 'manager', 'waiter')
    and exists (select 1 from public.customers c where c.id = customer_id and c.restaurant_id = public.current_staff_restaurant_id())
  );

drop policy if exists "admin reads bills" on public.bills;
create policy "admin reads bills" on public.bills
  for select to authenticated using (
    restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() in ('admin', 'manager')
  );

drop policy if exists "admin reads bill items" on public.bill_items;
create policy "admin reads bill items" on public.bill_items
  for select to authenticated using (
    public.current_staff_role() in ('admin', 'manager')
    and exists (select 1 from public.bills b where b.id = bill_id and b.restaurant_id = public.current_staff_restaurant_id())
  );
