-- SRMS — Captains / managers merge tables from the Tables screen. Safe to run more than once.
--
-- merge_tables({ restaurant_id, main_table, tables: [..] })
--   * The other tables are joined to the main table (status 'reserved', merged_into = main),
--     exactly like a queue guest given several tables, so the existing trigger frees them all
--     when the main table's order is billed or cancelled: one bill, one "free".
--   * Running orders are combined into ONE order on the main table:
--       - main table has an order  -> the other tables' dishes move into it;
--       - main table is free       -> the first other table's order moves to the main table,
--                                     then the rest are combined into it.
--     An order whose dishes moved is closed as 'cancelled' with a note (no dishes are lost or
--     re-sent to the kitchen; nothing is recorded as a cancelled dish).
--   * A table that other tables were joined to passes those tables on to the main table.
--
-- unmerge_table({ restaurant_id, table }) frees a joined table that has no order of its own.

create or replace function public.merge_tables(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_restaurant uuid := (p->>'restaurant_id')::uuid;
  v_main_no    integer := (p->>'main_table')::integer;
  v_extra_nos  integer[] := array(select distinct x::integer from jsonb_array_elements_text(p->'tables') as x where x::integer <> v_main_no);
  v_main       public.restaurant_tables%rowtype;
  v_t          public.restaurant_tables%rowtype;
  v_target     uuid;
  v_target_ord public.orders%rowtype;
  v_src        public.orders%rowtype;
  v_offset     integer;
  v_batch      integer;
  v_combined   integer := 0;
  v_closed     uuid[] := '{}';
begin
  if coalesce(array_length(v_extra_nos, 1), 0) = 0 then raise exception 'NO_TABLES'; end if;

  -- Lock every table involved, in a fixed order (no deadlocks between two captains)
  perform 1 from public.restaurant_tables
   where restaurant_id = v_restaurant and table_number = any(v_extra_nos || v_main_no)
   order by table_number for update;

  select * into v_main from public.restaurant_tables where restaurant_id = v_restaurant and table_number = v_main_no;
  if not found then raise exception 'TABLE_NOT_FOUND'; end if;
  if v_main.merged_into is not null then raise exception 'MAIN_IS_JOINED'; end if;
  if (select count(*) from public.restaurant_tables where restaurant_id = v_restaurant and table_number = any(v_extra_nos)) <> array_length(v_extra_nos, 1) then
    raise exception 'TABLE_NOT_FOUND';
  end if;
  if exists (select 1 from public.restaurant_tables where restaurant_id = v_restaurant and table_number = any(v_extra_nos)
              and merged_into is not null and merged_into <> v_main_no) then
    raise exception 'ALREADY_JOINED';
  end if;

  v_target := v_main.current_order_id;

  -- Main table free: the first other table's order becomes the main table's order
  if v_target is null then
    select t.* into v_t from public.restaurant_tables t
     where t.restaurant_id = v_restaurant and t.table_number = any(v_extra_nos) and t.current_order_id is not null
     order by array_position(v_extra_nos, t.table_number) limit 1;
    if found then
      v_target := v_t.current_order_id;
      update public.orders set table_id = v_main.id, table_number = v_main_no where id = v_target;
      -- tables joined to that table now belong to the main table
      update public.restaurant_tables set merged_into = v_main_no
       where restaurant_id = v_restaurant and merged_into = v_t.table_number;
      update public.restaurant_tables set current_order_id = null, customer_count = 0 where id = v_t.id;
      update public.restaurant_tables
         set status = 'occupied', current_order_id = v_target, customer_count = v_t.customer_count
       where id = v_main.id;
    end if;
  end if;

  -- Combine every other running order into the target order
  for v_t in
    select * from public.restaurant_tables
     where restaurant_id = v_restaurant and table_number = any(v_extra_nos) and current_order_id is not null
     order by array_position(v_extra_nos, table_number)
  loop
    select * into v_target_ord from public.orders where id = v_target for update;
    select * into v_src from public.orders where id = v_t.current_order_id for update;
    if v_src.id is not null and v_src.status not in ('completed', 'cancelled') then
      select coalesce(max(position) + 1, 0) into v_offset from public.order_items where order_id = v_target;
      v_batch := coalesce(v_target_ord.batch_count, 1);
      update public.order_items
         set order_id = v_target, position = position + v_offset, batch_number = batch_number + v_batch
       where order_id = v_src.id;
      update public.orders
         set batch_count = v_batch + coalesce(v_src.batch_count, 1),
             customer_count = customer_count + coalesce(v_src.customer_count, 0),
             -- new dishes arrived: an order that was ready / served is being prepared again
             status = case when status in ('ready', 'served') and v_src.status not in ('ready', 'served') then 'preparing' else status end
       where id = v_target;
      perform public.recalc_order_total(v_target);
      update public.orders
         set status = 'cancelled',
             notes = trim(both ' ' from notes || ' [Merged into order #' || v_target_ord.order_number || ' at T'
                     || case when v_main_no >= 100 then (v_main_no / 100) || '.' || (v_main_no % 100) else v_main_no::text end || ']')
       where id = v_src.id;
      perform public.recalc_order_total(v_src.id);
      v_combined := v_combined + 1;
      v_closed := v_closed || v_src.id;
    end if;
    update public.restaurant_tables set merged_into = v_main_no
     where restaurant_id = v_restaurant and merged_into = v_t.table_number;
    update public.restaurant_tables set current_order_id = null, customer_count = 0 where id = v_t.id;
  end loop;

  -- Join the tables to the main one
  update public.restaurant_tables
     set status = 'reserved', merged_into = v_main_no, current_order_id = null, customer_count = 0, bill_requested = false
   where restaurant_id = v_restaurant and table_number = any(v_extra_nos);

  -- A free main table with tables joined to it is held for that party
  update public.restaurant_tables set status = 'reserved'
   where id = v_main.id and current_order_id is null and status = 'available';

  return jsonb_build_object('order_id', v_target, 'combined', v_combined, 'closed', to_jsonb(v_closed));
end $$;

create or replace function public.unmerge_table(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_restaurant uuid := (p->>'restaurant_id')::uuid;
  v_t public.restaurant_tables%rowtype;
  v_main integer;
begin
  select * into v_t from public.restaurant_tables
   where restaurant_id = v_restaurant and table_number = (p->>'table')::integer for update;
  if not found then raise exception 'TABLE_NOT_FOUND'; end if;
  if v_t.merged_into is null then raise exception 'NOT_JOINED'; end if;
  if v_t.current_order_id is not null then raise exception 'HAS_ORDER'; end if;
  v_main := v_t.merged_into;
  update public.restaurant_tables set status = 'available', merged_into = null where id = v_t.id;
  -- The main table was only held for the party (no order) and nothing is joined to it any more
  update public.restaurant_tables set status = 'available'
   where restaurant_id = v_restaurant and table_number = v_main and status = 'reserved' and current_order_id is null
     and not exists (select 1 from public.restaurant_tables x where x.restaurant_id = v_restaurant and x.merged_into = v_main);
  return jsonb_build_object('table', v_t.table_number, 'main_table', v_main);
end $$;

revoke all on function public.merge_tables(jsonb) from public, anon, authenticated;
revoke all on function public.unmerge_table(jsonb) from public, anon, authenticated;
grant execute on function public.merge_tables(jsonb) to service_role;
grant execute on function public.unmerge_table(jsonb) to service_role;
