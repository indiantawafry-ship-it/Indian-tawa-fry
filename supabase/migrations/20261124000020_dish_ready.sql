-- SRMS — Kitchen display: mark each dish Ready on its own. Safe to run more than once.
--   * order_items.ready / ready_at: the kitchen ticked this dish as ready
--   * mark_items_ready(): tick / untick dishes; the order becomes Ready when every dish that is
--     not served yet is ready, and goes back to Preparing when one is unticked
--   * update_order_status('ready') ("Mark All Ready") ticks every dish
--   * edit_order keeps the ticks of dishes that stay on the order (and the order becomes Ready
--     when the only dish that was not ready is cancelled)

alter table public.order_items add column if not exists ready    boolean not null default false;
alter table public.order_items add column if not exists ready_at timestamptz;

-- ─── Tick / untick dishes ──────────────────────────────────────────────────
create or replace function public.mark_items_ready(p_order_id uuid, p_restaurant_id uuid, p_item_ids uuid[], p_ready boolean)
returns jsonb language plpgsql volatile as $$
declare
  v_order   public.orders%rowtype;
  v_changed jsonb;
  v_total   integer;
  v_ready   integer;
  v_status  text;
begin
  select * into v_order from public.orders
   where id = p_order_id and restaurant_id = p_restaurant_id and status not in ('completed', 'cancelled')
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  with changed as (
    update public.order_items
       set ready = p_ready, ready_at = case when p_ready then now() else null end
     where order_id = v_order.id and id = any(p_item_ids) and not served and ready is distinct from p_ready
    returning name, quantity, table_number
  )
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'quantity', quantity, 'tableNumber', table_number)), '[]'::jsonb)
    into v_changed from changed;

  select count(*), count(*) filter (where ready) into v_total, v_ready
    from public.order_items where order_id = v_order.id and not served;

  v_status := v_order.status;
  if v_total > 0 and v_ready = v_total and v_status in ('pending', 'accepted', 'preparing') then
    v_status := 'ready';
  elsif v_status = 'ready' and v_ready < v_total then
    v_status := 'preparing';
  elsif v_ready > 0 and v_status in ('pending', 'accepted') then
    v_status := 'preparing';
  end if;
  if v_status <> v_order.status then
    update public.orders set status = v_status where id = v_order.id;
  end if;

  return jsonb_build_object('order_id', v_order.id, 'status', v_status, 'status_changed', v_status <> v_order.status,
                            'ready', v_ready, 'total', v_total, 'changed', v_changed);
end;
$$;
revoke all on function public.mark_items_ready(uuid, uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.mark_items_ready(uuid, uuid, uuid[], boolean) to service_role;

-- ─── Order status: "Mark All Ready" ticks every dish ───────────────────────
create or replace function public.update_order_status(p_order_id uuid, p_restaurant_id uuid, p_status text)
returns jsonb language plpgsql volatile as $$
declare
  v_order public.orders%rowtype;
  v_freed integer := 0;
begin
  if p_status not in ('pending', 'accepted', 'preparing', 'ready', 'served', 'cancelled') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into v_order from public.orders
   where id = p_order_id and restaurant_id = p_restaurant_id and status not in ('completed', 'cancelled')
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  if p_status = 'served' then
    update public.order_items set served = true, served_at = coalesce(served_at, now()) where order_id = v_order.id;
  end if;
  if p_status = 'ready' then
    update public.order_items set ready = true, ready_at = coalesce(ready_at, now())
     where order_id = v_order.id and not served and not ready;
  end if;

  update public.orders
     set status = p_status,
         bill_requested = case when p_status = 'cancelled' then false else bill_requested end
   where id = v_order.id;

  if p_status = 'cancelled' and v_order.table_id is not null then
    update public.restaurant_tables
       set status = 'available', current_order_id = null, customer_count = 0, bill_requested = false, bill_requested_at = null
     where id = v_order.table_id and restaurant_id = p_restaurant_id and current_order_id = v_order.id;
    get diagnostics v_freed = row_count;
  end if;

  return jsonb_build_object('order_id', v_order.id, 'table_freed', v_freed > 0);
end;
$$;

-- ─── Editing an order keeps each remaining dish's Ready tick ───────────────
create or replace function public.edit_order(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_order public.orders%rowtype;
  v_ready jsonb;
begin
  select * into v_order from public.orders
   where id = (p->>'order_id')::uuid and restaurant_id = (p->>'restaurant_id')::uuid
     and status not in ('completed', 'cancelled')
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.version <> (p->>'expected_version')::integer then raise exception 'ORDER_CHANGED'; end if;

  if jsonb_typeof(p->'items') = 'array' then
    select coalesce(jsonb_object_agg(id::text, jsonb_build_object('ready', ready, 'ready_at', ready_at)), '{}'::jsonb)
      into v_ready from public.order_items where order_id = v_order.id and ready;
    delete from public.order_items where order_id = v_order.id;
    insert into public.order_items (id, order_id, position, menu_item_id, name, price, quantity, notes, served, added_at, served_at, batch_number, ready, ready_at)
    select coalesce(nullif(e.i->>'id', '')::uuid, gen_random_uuid()), v_order.id, (e.ord - 1)::integer,
           nullif(e.i->>'menu_item_id', '')::uuid, e.i->>'name', (e.i->>'price')::numeric, (e.i->>'quantity')::integer,
           coalesce(e.i->>'notes', ''), coalesce((e.i->>'served')::boolean, false),
           coalesce(nullif(e.i->>'added_at', '')::timestamptz, now()), nullif(e.i->>'served_at', '')::timestamptz,
           coalesce((e.i->>'batch_number')::integer, 1),
           coalesce((v_ready -> (e.i->>'id') ->> 'ready')::boolean, false),
           nullif(v_ready -> (e.i->>'id') ->> 'ready_at', '')::timestamptz
      from jsonb_array_elements(p->'items') with ordinality as e(i, ord);
  end if;

  update public.orders set
    batch_count = coalesce((p->>'batch_count')::integer, batch_count),
    status = coalesce(p->>'status', status),
    last_updated_by_waiter = coalesce(nullif(p->>'last_updated_by_waiter', '')::timestamptz, last_updated_by_waiter),
    notes = coalesce(p->>'notes', notes),
    customer_count = coalesce((p->>'customer_count')::integer, customer_count)
  where id = v_order.id;
  perform public.recalc_order_total(v_order.id);

  -- A dish removed / cancelled was the only one not ready yet: the order is now Ready
  if jsonb_typeof(p->'items') = 'array' and p->>'status' is null
     and exists (select 1 from public.order_items where order_id = v_order.id and not served)
     and not exists (select 1 from public.order_items where order_id = v_order.id and not served and not ready) then
    update public.orders set status = 'ready'
     where id = v_order.id and status in ('pending', 'accepted', 'preparing');
  end if;

  return jsonb_build_object('order_id', v_order.id);
end;
$$;

notify pgrst, 'reload schema';

-- Check: should show ready and ready_at
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'order_items' and column_name in ('ready', 'ready_at');
