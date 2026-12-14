-- SRMS — Bill History → "Edit & Print": change the dishes of a bill that was already generated
-- (a dish spoilt / sent back / added after billing). The SAME bill (same Bill No, same order) is
-- updated; no new bill or order. Reports follow, since they are calculated from bills and their
-- dish lines. Safe to run more than once.

-- Who edited the bill, when, how often, and what it was before the first edit
alter table public.bills add column if not exists edited_at       timestamptz;
alter table public.bills add column if not exists edited_by_name  text not null default '';
alter table public.bills add column if not exists edit_count      integer not null default 0;
alter table public.bills add column if not exists original_total  numeric(12,2);

-- Replace the dish lines and the amounts of one bill, all in one step.
--   p = { bill_id, restaurant_id, expected_updated_at, items: [{ name, quantity, price }],
--         subtotal, discount_amount, gst_amount, total_amount, edited_by_name }
-- The amounts are worked out by the server with the same maths as a new bill.
create or replace function public.edit_bill(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_bill public.bills%rowtype;
begin
  select * into v_bill from public.bills
   where id = (p->>'bill_id')::uuid and restaurant_id = (p->>'restaurant_id')::uuid
   for update;
  if not found then raise exception 'BILL_NOT_FOUND'; end if;
  -- Someone else edited this bill while it was open on this screen
  if nullif(p->>'expected_updated_at', '') is not null
     and v_bill.updated_at is distinct from (p->>'expected_updated_at')::timestamptz then
    raise exception 'BILL_CHANGED';
  end if;
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'BILL_EMPTY';
  end if;

  delete from public.bill_items where bill_id = v_bill.id;
  insert into public.bill_items (bill_id, position, name, quantity, price, total)
  select v_bill.id, (e.ord - 1)::integer, e.i->>'name', (e.i->>'quantity')::integer,
         (e.i->>'price')::numeric, (e.i->>'quantity')::integer * (e.i->>'price')::numeric
    from jsonb_array_elements(p->'items') with ordinality as e(i, ord);

  update public.bills set
    subtotal        = (p->>'subtotal')::numeric,
    discount_amount = (p->>'discount_amount')::numeric,
    gst_amount      = (p->>'gst_amount')::numeric,
    total_amount    = (p->>'total_amount')::numeric,
    original_total  = coalesce(original_total, v_bill.total_amount),
    edited_at       = now(),
    edited_by_name  = coalesce(p->>'edited_by_name', ''),
    edit_count      = edit_count + 1,
    updated_at      = now()
  where id = v_bill.id;

  return jsonb_build_object('bill_id', v_bill.id);
end;
$$;

revoke all on function public.edit_bill(jsonb) from public, anon, authenticated;
grant execute on function public.edit_bill(jsonb) to service_role;

notify pgrst, 'reload schema';

-- Check: should show edited_at, edited_by_name, edit_count, original_total
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'bills'
   and column_name in ('edited_at', 'edited_by_name', 'edit_count', 'original_total');
