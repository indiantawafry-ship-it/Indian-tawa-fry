-- SRMS — Shift Table: guests who already ordered move to another, free table.
-- The SAME order moves (number, dishes, Ready / Served ticks, notes, guests): no new order and no
-- new KOT. The old table becomes free. Safe to run more than once.

-- Tables this order was moved from: the paper KOT still has that number, so the kitchen screen
-- shows "T5.3 (was T1.2)"
alter table public.orders add column if not exists shifted_from integer[] not null default '{}';

-- p = { restaurant_id, from, to, old_name, new_name }   (names: "Table 1.2 Guest" -> "Table 5.3 Guest")
create or replace function public.shift_table(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_restaurant uuid := (p->>'restaurant_id')::uuid;
  v_from_no    integer := (p->>'from')::integer;
  v_to_no      integer := (p->>'to')::integer;
  v_from       public.restaurant_tables%rowtype;
  v_to         public.restaurant_tables%rowtype;
  v_order      public.orders%rowtype;
begin
  if v_from_no = v_to_no then raise exception 'SAME_TABLE'; end if;

  -- "nowait": if someone is billing or ordering on these tables this very moment, the shift stops
  -- (TABLE_BUSY) instead of making them wait
  begin
    select * into v_from from public.restaurant_tables
     where restaurant_id = v_restaurant and table_number = v_from_no for update nowait;
    if not found then raise exception 'TABLE_NOT_FOUND'; end if;
    select * into v_to from public.restaurant_tables
     where restaurant_id = v_restaurant and table_number = v_to_no for update nowait;
    if not found then raise exception 'TABLE_NOT_FOUND'; end if;
    select * into v_order from public.orders
     where id = v_from.current_order_id and status not in ('completed', 'cancelled') for update nowait;
    if not found then raise exception 'NO_ORDER'; end if;
  exception when lock_not_available then
    raise exception 'TABLE_BUSY';
  end;

  if v_from.merged_into is not null or exists (
    select 1 from public.restaurant_tables where restaurant_id = v_restaurant and merged_into = v_from_no
  ) then raise exception 'TABLE_MERGED'; end if;

  if v_to.status <> 'available' or v_to.current_order_id is not null or v_to.merged_into is not null or exists (
    select 1 from public.orders
     where restaurant_id = v_restaurant and table_number = v_to_no and status not in ('completed', 'cancelled')
  ) then raise exception 'TABLE_NOT_FREE'; end if;

  update public.orders set
    table_id      = v_to.id,
    table_number  = v_to_no,
    customer_name = case when customer_name = p->>'old_name' then p->>'new_name' else customer_name end,
    -- moved back to an earlier table: that one is not a "was" table any more
    shifted_from  = array_remove(array_remove(shifted_from, v_from_no), v_to_no) || v_from_no
  where id = v_order.id;
  -- the whole party sits at the new table now
  update public.order_items set table_number = null where order_id = v_order.id and table_number is not null;

  update public.restaurant_tables
     set status = 'available', current_order_id = null, customer_count = 0, bill_requested = false, bill_requested_at = null
   where id = v_from.id;
  update public.restaurant_tables
     set status = 'occupied', current_order_id = v_order.id, customer_count = v_from.customer_count,
         bill_requested = v_from.bill_requested, bill_requested_at = v_from.bill_requested_at
   where id = v_to.id;

  return jsonb_build_object('order_id', v_order.id);
end;
$$;

revoke all on function public.shift_table(jsonb) from public, anon, authenticated;
grant execute on function public.shift_table(jsonb) to service_role;

notify pgrst, 'reload schema';

-- Check: should show shifted_from
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'orders' and column_name = 'shifted_from';
