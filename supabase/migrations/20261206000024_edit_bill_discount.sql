-- SRMS — Bill History → "Edit & Print" with a discount: the edited bill can also get, change or
-- lose its discount (% or ₹, with the reason) and be made with or without GST (family visit).
-- edit_bill2 does everything edit_bill does (dishes, amounts, who edited) and also saves the
-- discount and the GST rate. Same Bill No, no new bill. Safe to run more than once.
--   p = edit_bill's fields + { discount_type: '' | 'percent' | 'amount', discount_value, discount_reason, gst_rate }
create or replace function public.edit_bill2(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  r jsonb;
begin
  if coalesce(p->>'discount_type', '') not in ('', 'percent', 'amount') then raise exception 'BAD_DISCOUNT'; end if;
  r := public.edit_bill(p);
  update public.bills set
    discount_type   = coalesce(p->>'discount_type', ''),
    discount_value  = coalesce((p->>'discount_value')::numeric, 0),
    discount_reason = left(coalesce(p->>'discount_reason', ''), 80),
    gst_rate        = (p->>'gst_rate')::numeric
  where id = (r->>'bill_id')::uuid;
  return r;
end;
$$;

revoke all on function public.edit_bill2(jsonb) from public, anon, authenticated;
grant execute on function public.edit_bill2(jsonb) to service_role;

notify pgrst, 'reload schema';

-- Check: should show edit_bill2
select proname from pg_proc where proname = 'edit_bill2';
