-- SRMS — "Send to Kitchen" only counts once. Safe to run more than once.
--
-- Peak-hour test (PEAK-01/02): a double tap, or a retry after the phone lost the server's answer,
-- sent the same dishes twice (double food in the kitchen, double charge on the bill).
-- Every send from the order / parcel screen now carries a unique request key. The first request
-- with a key places the order; any repeat of the same key returns that order unchanged.

create table if not exists public.order_request_keys (
  request_key    text primary key,
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  order_id       uuid references public.orders (id) on delete cascade,
  created_at     timestamptz not null default now()
);
create index if not exists order_request_keys_created_idx on public.order_request_keys (created_at);
alter table public.order_request_keys enable row level security;   -- server (service role) only

-- place_order, at most once per request key. Identical requests arriving together wait for each
-- other (advisory lock on the key), so the second one sees the first one's result.
create or replace function public.place_order_once(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_key   text := nullif(p->>'request_key', '');
  v_seen  uuid;
  v_res   jsonb;
begin
  if v_key is null then
    return public.place_order(p);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_key, 0));
  select order_id into v_seen from public.order_request_keys where request_key = v_key;
  if found then
    return jsonb_build_object('order_id', v_seen, 'created', false, 'duplicate', true);
  end if;
  v_res := public.place_order(p);
  insert into public.order_request_keys (request_key, restaurant_id, order_id)
  values (v_key, (p->>'restaurant_id')::uuid, (v_res->>'order_id')::uuid);
  -- keep the table small: keys older than 2 days are of no use
  delete from public.order_request_keys where created_at < now() - interval '2 days';
  return v_res;
end;
$$;

revoke all on function public.place_order_once(jsonb) from public, anon, authenticated;
grant execute on function public.place_order_once(jsonb) to service_role;

-- KOT printing order (peak-hour test PEAK-03): when the print program was closed mid-print, the
-- KOTs it had taken stayed "printing" for 2 minutes while newer ones printed first (a CANCELLED
-- slip could come out before the dish's KOT). Now: KOTs of one order print strictly in order,
-- and a KOT left "printing" is handed out again after 30 seconds.
create or replace function public.claim_kot_jobs(p_restaurant_id uuid, p_limit integer)
returns setof public.kot_jobs language sql volatile security definer set search_path = public as $$
  update public.kot_jobs j
     set status = 'printing', claimed_at = now()
   where j.id in (
     select k.id from public.kot_jobs k
      where k.restaurant_id = p_restaurant_id
        and (k.status = 'waiting' or (k.status = 'printing' and k.claimed_at < now() - interval '30 seconds'))
        -- an earlier KOT of the same order that is not printed yet goes first
        and not exists (
          select 1 from public.kot_jobs e
           where e.order_id = k.order_id and e.id <> k.id
             and e.status <> 'printed' and e.created_at < k.created_at
        )
      order by k.created_at
      limit greatest(1, least(p_limit, 20))
      for update skip locked
   )
  returning j.*;
$$;
revoke all on function public.claim_kot_jobs(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_kot_jobs(uuid, integer) to service_role;

notify pgrst, 'reload schema';

-- Check: should show order_request_keys
select 'order_request_keys' as name where to_regclass('public.order_request_keys') is not null;
