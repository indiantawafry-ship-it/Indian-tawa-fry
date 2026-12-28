-- Indian Tawa Fry: complete database setup for a NEW Supabase project.
-- Paste this whole file into SQL Editor and click Run once.

-- Restaurant POS — complete database setup for a NEW Supabase project (all migrations, in order).
-- Run once: Supabase -> SQL Editor -> New query -> paste this whole file -> Run.

-- ======================================================================
-- 20261028000001_schema.sql
-- ======================================================================
-- SRMS — Smart Restaurant Management System
-- Schema: tables, constraints and indexes (replaces the Mongoose models).
--
-- Single-restaurant build: there is exactly one row in `restaurants`, but every record
-- still carries restaurant_id so data stays scoped exactly like the original app.
-- `legacy_id` columns hold the MongoDB ObjectId of migrated records (see scripts/migrate-from-mongo.mjs).

-- ─── Helpers ────────────────────────────────────────────────────────────────

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ─── Restaurant ─────────────────────────────────────────────────────────────

create table public.restaurants (
  id              uuid primary key default gen_random_uuid(),
  legacy_id       text unique,
  name            text not null,
  slug            text not null unique,
  email           text not null,
  phone           text not null default '',
  address         text not null default '',
  gst_number      text not null default '',
  gst_rate        numeric(5,2) not null default 5 check (gst_rate >= 0 and gst_rate <= 28),
  fssai_number    text not null default '',
  receipt_footer  text not null default 'Thank you for dining with us!',
  currency        text not null default 'INR',
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger restaurants_updated_at before update on public.restaurants
  for each row execute function public.set_updated_at();

-- ─── Staff (admin / waiter / kitchen) ───────────────────────────────────────
-- Login credentials live in Supabase Auth (auth.users); this is the staff profile.

create table public.staff (
  id             uuid primary key references auth.users (id) on delete cascade,
  legacy_id      text unique,
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  name           text not null,
  email          text not null,
  role           text not null check (role in ('admin', 'waiter', 'kitchen')),
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index staff_email_key on public.staff (lower(email));
create index staff_restaurant_idx on public.staff (restaurant_id);
create trigger staff_updated_at before update on public.staff
  for each row execute function public.set_updated_at();

-- ─── Tables ─────────────────────────────────────────────────────────────────

create table public.restaurant_tables (
  id                 uuid primary key default gen_random_uuid(),
  legacy_id          text unique,
  restaurant_id      uuid not null references public.restaurants (id) on delete cascade,
  table_number       integer not null check (table_number >= 1),
  capacity           integer not null default 4 check (capacity >= 1),
  status             text not null default 'available' check (status in ('available', 'occupied', 'reserved')),
  current_order_id   uuid,
  customer_count     integer not null default 0,
  -- Set when the customer taps "Call for Bill"; cleared when the bill is generated
  bill_requested     boolean not null default false,
  bill_requested_at  timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (restaurant_id, table_number)
);
create trigger restaurant_tables_updated_at before update on public.restaurant_tables
  for each row execute function public.set_updated_at();

-- ─── Menu ───────────────────────────────────────────────────────────────────

create table public.categories (
  id             uuid primary key default gen_random_uuid(),
  legacy_id      text unique,
  restaurant_id  uuid references public.restaurants (id) on delete cascade,
  name           text not null,
  icon           text not null default '🍽️',
  is_active      boolean not null default true,
  sort_order     integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (restaurant_id, name)
);
create trigger categories_updated_at before update on public.categories
  for each row execute function public.set_updated_at();

create table public.menu_items (
  id             uuid primary key default gen_random_uuid(),
  legacy_id      text unique,
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  name           text not null,
  -- Category is stored by name, as in the original app (renaming a category renames it here too)
  category       text not null,
  price          numeric(12,2) not null check (price >= 0),
  description    text not null default '',
  available      boolean not null default true,
  is_veg         boolean not null default true,
  image          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index menu_items_restaurant_category_idx on public.menu_items (restaurant_id, category, name);
create index menu_items_restaurant_name_idx on public.menu_items (restaurant_id, lower(name));
create trigger menu_items_updated_at before update on public.menu_items
  for each row execute function public.set_updated_at();

-- ─── Customers & loyalty ────────────────────────────────────────────────────

create table public.customers (
  id                   uuid primary key default gen_random_uuid(),
  legacy_id            text unique,
  restaurant_id        uuid references public.restaurants (id) on delete cascade,
  customer_code        text not null unique,          -- "CUS_10001" (customerId in the original app)
  name                 text not null,
  phone                text not null,
  reward_token         text not null unique,          -- shown as a QR on the customer's phone
  total_stamps         integer not null default 0 check (total_stamps >= 0),
  max_stamps_per_card  integer not null default 8,
  active_table         integer,
  last_visit           timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index customers_phone_idx on public.customers (phone);
create index customers_restaurant_last_visit_idx on public.customers (restaurant_id, last_visit desc, created_at desc);
create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

create table public.loyalty_settings (
  id                   uuid primary key default gen_random_uuid(),
  legacy_id            text unique,
  restaurant_id        uuid unique references public.restaurants (id) on delete cascade,
  stamps_per_card      integer not null default 8 check (stamps_per_card between 2 and 24),
  min_spend_for_stamp  numeric(12,2) not null default 200 check (min_spend_for_stamp >= 0),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create trigger loyalty_settings_updated_at before update on public.loyalty_settings
  for each row execute function public.set_updated_at();

create table public.loyalty_milestones (
  id               uuid primary key default gen_random_uuid(),
  settings_id      uuid not null references public.loyalty_settings (id) on delete cascade,
  position         integer not null default 0,
  milestone_id     text not null,
  required_stamps  integer not null check (required_stamps >= 1),
  title            text not null,
  description      text not null default '',
  reward_type      text not null default 'discount_percent' check (reward_type in ('free_item', 'discount_percent', 'discount_flat')),
  reward_value     numeric(12,2) not null default 0 check (reward_value >= 0),
  icon             text not null default '🎁',
  is_active        boolean not null default true
);
create index loyalty_milestones_settings_idx on public.loyalty_milestones (settings_id, position);

-- ─── Orders ─────────────────────────────────────────────────────────────────

create table public.orders (
  id                        uuid primary key default gen_random_uuid(),
  legacy_id                 text unique,
  restaurant_id             uuid not null references public.restaurants (id) on delete cascade,
  order_number              integer not null,
  order_type                text not null default 'dine_in' check (order_type in ('dine_in', 'dine-in', 'takeaway')),
  table_id                  uuid references public.restaurant_tables (id) on delete set null,
  table_number              integer,
  customer_name             text not null default '',
  customer_phone            text not null default '',
  customer_id               uuid references public.customers (id) on delete set null,
  customer_code             text not null default '',
  applied_reward_id         text,
  applied_reward_title      text,
  applied_reward_type       text,
  applied_reward_discount   numeric(12,2) not null default 0,
  takeaway_token            text not null default '',
  waiter_id                 uuid references public.staff (id) on delete set null,
  waiter_name               text,
  status                    text not null default 'pending'
                            check (status in ('pending', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled', 'placed')),
  total_amount              numeric(12,2) not null default 0,
  customer_count            integer not null default 1,
  notes                     text not null default '',
  -- Total number of item batches so far (1 = original order, 2+ = later additions)
  batch_count               integer not null default 1,
  last_updated_by_waiter    timestamptz,
  -- "Call for bill" from the customer's phone
  bill_requested            boolean not null default false,
  bill_requested_at         timestamptz,
  payment_preference        text not null default '' check (payment_preference in ('', 'cash', 'upi', 'card')),
  requested_reward_id       text not null default '',
  -- Bumped on every update; billing and item edits check it so they never act on stale data
  version                   integer not null default 1,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  unique (restaurant_id, order_number)
);
create index orders_restaurant_created_idx on public.orders (restaurant_id, created_at desc);
create index orders_restaurant_status_idx on public.orders (restaurant_id, status);
create index orders_restaurant_table_idx on public.orders (restaurant_id, table_number, created_at desc);
create index orders_customer_idx on public.orders (customer_id);
create index orders_customer_code_idx on public.orders (customer_code) where customer_code <> '';

create or replace function public.bump_order_version() returns trigger
language plpgsql as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger orders_version before update on public.orders
  for each row execute function public.bump_order_version();

alter table public.restaurant_tables
  add constraint restaurant_tables_current_order_fk
  foreign key (current_order_id) references public.orders (id) on delete set null;

create table public.order_items (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.orders (id) on delete cascade,
  position       integer not null default 0,
  menu_item_id   uuid references public.menu_items (id) on delete set null,
  name           text not null,
  price          numeric(12,2) not null check (price >= 0),
  quantity       integer not null check (quantity >= 1),
  notes          text not null default '',
  served         boolean not null default false,
  added_at       timestamptz not null default now(),
  served_at      timestamptz,
  batch_number   integer not null default 1
);
create index order_items_order_idx on public.order_items (order_id, position);

-- customer.orders in the original app: every order a customer took part in
create table public.customer_orders (
  customer_id  uuid not null references public.customers (id) on delete cascade,
  order_id     uuid not null references public.orders (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (customer_id, order_id)
);
create index customer_orders_order_idx on public.customer_orders (order_id);

create table public.customer_rewards (
  id               uuid primary key default gen_random_uuid(),
  customer_id      uuid not null references public.customers (id) on delete cascade,
  position         integer not null default 0,
  reward_id        text not null,
  title            text not null,
  description      text not null default '',
  required_stamps  integer not null,
  reward_type      text not null default 'discount_percent' check (reward_type in ('free_item', 'discount_percent', 'discount_flat')),
  reward_value     numeric(12,2) not null default 0,
  status           text not null default 'locked' check (status in ('locked', 'available', 'redeemed', 'expired')),
  unlocked_at      timestamptz,
  redeemed_at      timestamptz,
  order_id         uuid references public.orders (id) on delete set null,
  unique (customer_id, reward_id)
);
create index customer_rewards_customer_idx on public.customer_rewards (customer_id, position);
create index customer_rewards_available_idx on public.customer_rewards (customer_id) where status = 'available';

-- ─── Bills ──────────────────────────────────────────────────────────────────

create table public.bills (
  id                       uuid primary key default gen_random_uuid(),
  legacy_id                text unique,
  restaurant_id            uuid not null references public.restaurants (id) on delete cascade,
  bill_number              integer not null,
  -- One bill per order: a retried or concurrent "Generate Bill" can never create a second one
  order_id                 uuid not null unique references public.orders (id) on delete restrict,
  order_number             integer,
  order_type               text not null default 'dine_in' check (order_type in ('dine_in', 'takeaway')),
  table_number             integer,
  customer_name            text not null default '',
  customer_phone           text not null default '',
  customer_id              uuid references public.customers (id) on delete set null,
  takeaway_token           text not null default '',
  subtotal                 numeric(12,2) not null,
  discount_amount          numeric(12,2) not null default 0,
  applied_reward_id        text,
  applied_reward_title     text,
  applied_reward_type      text,
  applied_reward_discount  numeric(12,2) not null default 0,
  gst_rate                 numeric(5,2) not null default 5,
  gst_amount               numeric(12,2) not null default 0,
  total_amount             numeric(12,2) not null,
  payment_mode             text not null check (payment_mode in ('cash', 'upi', 'card')),
  payment_status           text not null default 'paid' check (payment_status in ('paid', 'pending')),
  customer_count           integer not null default 1,
  billed_by                uuid references public.staff (id) on delete set null,
  billed_by_name           text not null default '',
  stamp_awarded            boolean not null default false,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (restaurant_id, bill_number)
);
create index bills_restaurant_created_idx on public.bills (restaurant_id, created_at desc);
create trigger bills_updated_at before update on public.bills
  for each row execute function public.set_updated_at();

create table public.bill_items (
  id        uuid primary key default gen_random_uuid(),
  bill_id   uuid not null references public.bills (id) on delete cascade,
  position  integer not null default 0,
  name      text not null,
  quantity  integer not null,
  price     numeric(12,2) not null,
  total     numeric(12,2) not null
);
create index bill_items_bill_idx on public.bill_items (bill_id, position);

-- ─── Infrastructure ─────────────────────────────────────────────────────────

-- Atomic counters for human-readable numbers (bill #, order #, customer ID)
create table public.counters (
  key  text primary key,
  seq  bigint not null
);

-- Shared rate-limit buckets (works across serverless instances)
create table public.rate_limits (
  key       text primary key,
  count     integer not null,
  reset_at  timestamptz not null
);
create index rate_limits_reset_idx on public.rate_limits (reset_at);

-- Realtime topics a customer browser (anon key) may listen to. Granted at table check-in.
create table public.realtime_topics (
  topic       text primary key,
  expires_at  timestamptz not null
);

-- ======================================================================
-- 20261028000002_functions.sql
-- ======================================================================
-- SRMS — business operations that must be atomic.
-- These run inside a single transaction each, with row locks, so concurrent requests
-- (two cashiers, a retried request, a waiter and a customer ordering at once) can't
-- produce duplicate bills, duplicate order numbers or inconsistent tables.
--
-- They are called only by the Next.js server with the service-role key (EXECUTE is
-- revoked from anon/authenticated at the end of this file). Validation, pricing and
-- bill maths happen in src/server before the call, exactly as in the original Express code.

-- ─── Counters ───────────────────────────────────────────────────────────────

-- Next number for `p_key`. On first use the counter starts after `p_seed`
-- (the highest number already stored), so migrated data keeps counting on.
create or replace function public.next_counter(p_key text, p_seed bigint)
returns bigint language sql volatile as $$
  insert into public.counters as c (key, seq) values (p_key, p_seed + 1)
  on conflict (key) do update set seq = c.seq + 1
  returning seq;
$$;

create or replace function public.next_order_number(p_restaurant_id uuid)
returns integer language sql volatile as $$
  select public.next_counter(
    'order:' || p_restaurant_id,
    (select coalesce(max(order_number), 1000) from public.orders where restaurant_id = p_restaurant_id)
  )::integer;
$$;

create or replace function public.next_bill_number(p_restaurant_id uuid)
returns integer language sql volatile as $$
  select public.next_counter(
    'bill:' || p_restaurant_id,
    (select coalesce(max(bill_number), 5000) from public.bills where restaurant_id = p_restaurant_id)
  )::integer;
$$;

create or replace function public.next_customer_code()
returns text language sql volatile as $$
  select 'CUS_' || public.next_counter(
    'customer',
    (select greatest(10000, coalesce(max(nullif(regexp_replace(customer_code, '\D', '', 'g'), '')::bigint), 10000))
       from public.customers)
  );
$$;

-- ─── Rate limiting ──────────────────────────────────────────────────────────

create or replace function public.hit_rate_limit(p_key text, p_window_seconds integer, p_max integer)
returns jsonb language plpgsql volatile as $$
declare
  v_row public.rate_limits%rowtype;
begin
  insert into public.rate_limits as r (key, count, reset_at)
  values (p_key, 1, now() + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set count = case when r.reset_at <= now() then 1 else r.count + 1 end,
        reset_at = case when r.reset_at <= now() then now() + make_interval(secs => p_window_seconds) else r.reset_at end
  returning * into v_row;

  -- Opportunistic cleanup of expired buckets
  if random() < 0.02 then
    delete from public.rate_limits where reset_at < now() - interval '1 hour';
  end if;

  return jsonb_build_object(
    'allowed', v_row.count <= p_max,
    'retry_after', greatest(0, ceil(extract(epoch from (v_row.reset_at - now()))))::integer
  );
end;
$$;

-- ─── Defaults ───────────────────────────────────────────────────────────────

create or replace function public.get_or_create_loyalty_settings(p_restaurant_id uuid)
returns uuid language plpgsql volatile as $$
declare
  v_id uuid;
begin
  select id into v_id from public.loyalty_settings where restaurant_id is not distinct from p_restaurant_id;
  if v_id is not null then return v_id; end if;

  insert into public.loyalty_settings (restaurant_id, stamps_per_card, min_spend_for_stamp)
  values (p_restaurant_id, 8, 200)
  on conflict (restaurant_id) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.loyalty_settings where restaurant_id is not distinct from p_restaurant_id;
    return v_id;
  end if;

  insert into public.loyalty_milestones (settings_id, position, milestone_id, required_stamps, title, description, reward_type, reward_value, icon, is_active)
  values
    (v_id, 0, 'milestone_coffee_4', 4, 'Free Coffee', 'Get a complimentary freshly brewed espresso or cappuccino', 'free_item', 0, '☕', true),
    (v_id, 1, 'milestone_discount_8', 8, '20% OFF', 'Enjoy 20% off your entire dining bill', 'discount_percent', 20, '🏷️', true);
  return v_id;
end;
$$;

create or replace function public.get_or_create_default_categories(p_restaurant_id uuid)
returns void language plpgsql volatile as $$
begin
  perform pg_advisory_xact_lock(hashtext('categories:' || coalesce(p_restaurant_id::text, '')));
  if exists (select 1 from public.categories where restaurant_id is not distinct from p_restaurant_id) then
    return;
  end if;
  insert into public.categories (restaurant_id, name, icon, sort_order) values
    (p_restaurant_id, 'Starters', '🥟', 1),
    (p_restaurant_id, 'Main Course', '🍲', 2),
    (p_restaurant_id, 'Pizza', '🍕', 3),
    (p_restaurant_id, 'Burgers', '🍔', 4),
    (p_restaurant_id, 'Beverages', '🥤', 5),
    (p_restaurant_id, 'Desserts', '🍰', 6);
end;
$$;

-- ─── Loyalty rewards (Customer.initDefaultRewards + evaluateRewards) ────────

-- Generates the reward tiers for every stamp-card cycle the customer has reached and
-- unlocks the ones their stamps now cover. Idempotent: safe to run at any time.
create or replace function public.sync_customer_rewards(p_customer_id uuid)
returns void language plpgsql volatile as $$
declare
  v_cust        public.customers%rowtype;
  v_settings_id uuid;
  v_spc         integer;
  v_use_default boolean;
  v_cycles      integer;
  v_c           integer;
  v_m           record;
  v_req         integer;
  v_rid         text;
  v_title       text;
  v_legacy      text;
  v_existing    public.customer_rewards%rowtype;
  v_pos         integer;
begin
  select * into v_cust from public.customers where id = p_customer_id;
  if not found then return; end if;

  select ls.id, ls.stamps_per_card into v_settings_id, v_spc
    from public.loyalty_settings ls where ls.restaurant_id is not distinct from v_cust.restaurant_id;

  if v_settings_id is not null then
    v_spc := coalesce(nullif(v_spc, 0), 8);
    if v_cust.max_stamps_per_card is distinct from v_spc then
      update public.customers set max_stamps_per_card = v_spc where id = p_customer_id;
    end if;
    -- Custom milestones are used when any exist (only the active ones); otherwise the defaults
    v_use_default := not exists (select 1 from public.loyalty_milestones where settings_id = v_settings_id);
  else
    v_spc := coalesce(nullif(v_cust.max_stamps_per_card, 0), 8);
    v_use_default := true;
  end if;

  v_cycles := greatest(1, (greatest(0, v_cust.total_stamps - 1) / v_spc) + 1);
  select coalesce(max(position), -1) + 1 into v_pos from public.customer_rewards where customer_id = p_customer_id;

  for v_c in 1..v_cycles loop
    for v_m in
      select * from (
        select m.position as pos, m.milestone_id, m.required_stamps, m.title, m.description, m.reward_type, m.reward_value
          from public.loyalty_milestones m
         where not v_use_default and m.settings_id = v_settings_id and m.is_active
        union all
        select d.* from (values
          (0, 'milestone_coffee_4', 4, 'Free Coffee', 'Get a complimentary freshly brewed espresso or cappuccino', 'free_item', 0::numeric),
          (1, 'milestone_discount_8', 8, '20% OFF', 'Enjoy 20% off your entire dining bill', 'discount_percent', 20::numeric)
        ) as d(pos, milestone_id, required_stamps, title, description, reward_type, reward_value)
         where v_use_default
      ) ms order by ms.pos
    loop
      v_req := v_m.required_stamps + (v_c - 1) * v_spc;
      v_rid := coalesce(nullif(v_m.milestone_id, ''), 'milestone') || '_c' || v_c || '_' || v_req;
      v_title := case when v_c = 1 then v_m.title else v_m.title || ' (Card #' || v_c || ')' end;
      v_legacy := case
        when v_m.reward_type = 'free_item' and v_req = 4 then 'rew_coffee_4'
        when v_m.reward_type = 'discount_percent' and v_req = 8 then 'rew_discount_8'
        else null end;

      select * into v_existing from public.customer_rewards
       where customer_id = p_customer_id and (reward_id = v_rid or (v_legacy is not null and reward_id = v_legacy))
       order by position limit 1;

      if not found then
        insert into public.customer_rewards (customer_id, position, reward_id, title, description, required_stamps, reward_type, reward_value, status)
        values (p_customer_id, v_pos, v_rid, v_title, coalesce(v_m.description, ''), v_req,
                coalesce(nullif(v_m.reward_type, ''), 'discount_percent'), coalesce(v_m.reward_value, 0),
                case when v_cust.total_stamps >= v_req then 'available' else 'locked' end)
        on conflict (customer_id, reward_id) do nothing;
        v_pos := v_pos + 1;
      elsif v_existing.status = 'locked' and v_cust.total_stamps >= v_req then
        update public.customer_rewards set status = 'available', unlocked_at = now() where id = v_existing.id;
      end if;
    end loop;
  end loop;

  -- evaluateRewards(): unlock anything the stamps now cover
  update public.customer_rewards
     set status = 'available', unlocked_at = now()
   where customer_id = p_customer_id and status = 'locked' and required_stamps <= v_cust.total_stamps;
end;
$$;

-- ─── Customer check-in from the table QR code ───────────────────────────────

create or replace function public.customer_check_in(
  p_restaurant_id uuid, p_name text, p_phone text, p_table_number integer, p_reward_token text
) returns uuid language plpgsql volatile as $$
declare
  v_id uuid;
begin
  -- Two phones checking in with the same number at the same moment must not create two profiles
  perform pg_advisory_xact_lock(hashtext('customer-phone:' || p_phone));

  select id into v_id from public.customers where phone = p_phone order by created_at limit 1 for update;
  if v_id is not null then
    update public.customers
       set name = p_name, active_table = p_table_number, last_visit = now(), reward_token = p_reward_token
     where id = v_id;
  else
    insert into public.customers (restaurant_id, customer_code, name, phone, reward_token, total_stamps, active_table, last_visit)
    values (p_restaurant_id, public.next_customer_code(), p_name, p_phone, p_reward_token, 0, p_table_number, now())
    returning id into v_id;
  end if;

  perform public.sync_customer_rewards(v_id);
  return v_id;
end;
$$;

-- ─── Stamps ─────────────────────────────────────────────────────────────────

-- Returns the stamp count before the change (to work out newly unlocked rewards).
create or replace function public.add_customer_stamps(p_customer_id uuid, p_count integer)
returns integer language plpgsql volatile as $$
declare
  v_old integer;
begin
  select total_stamps into v_old from public.customers where id = p_customer_id for update;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  update public.customers set total_stamps = v_old + p_count where id = p_customer_id;
  perform public.sync_customer_rewards(p_customer_id);
  return v_old;
end;
$$;

-- ─── Loyalty program settings ───────────────────────────────────────────────

-- p_milestones = null leaves the milestones untouched.
create or replace function public.update_loyalty_settings(
  p_restaurant_id uuid, p_stamps_per_card integer, p_min_spend numeric, p_milestones jsonb
) returns uuid language plpgsql volatile as $$
declare
  v_id uuid;
  v_cust uuid;
begin
  v_id := public.get_or_create_loyalty_settings(p_restaurant_id);
  perform 1 from public.loyalty_settings where id = v_id for update;

  update public.loyalty_settings
     set stamps_per_card = coalesce(p_stamps_per_card, stamps_per_card),
         min_spend_for_stamp = coalesce(p_min_spend, min_spend_for_stamp)
   where id = v_id;

  if p_milestones is not null then
    delete from public.loyalty_milestones where settings_id = v_id;
    insert into public.loyalty_milestones (settings_id, position, milestone_id, required_stamps, title, description, reward_type, reward_value, icon, is_active)
    select v_id, (e.ord - 1)::integer, e.m->>'milestoneId', (e.m->>'requiredStamps')::integer, e.m->>'title',
           coalesce(e.m->>'description', ''), e.m->>'rewardType', (e.m->>'rewardValue')::numeric,
           coalesce(e.m->>'icon', '🎁'), coalesce((e.m->>'isActive')::boolean, true)
      from jsonb_array_elements(p_milestones) with ordinality as e(m, ord);
  end if;

  -- Sync every customer with the new stamp card and milestones
  for v_cust in select id from public.customers where restaurant_id is not distinct from p_restaurant_id or restaurant_id is null loop
    perform public.sync_customer_rewards(v_cust);
  end loop;
  return v_id;
end;
$$;

-- ─── Orders ─────────────────────────────────────────────────────────────────

create or replace function public.recalc_order_total(p_order_id uuid)
returns void language sql volatile as $$
  update public.orders
     set total_amount = coalesce((select sum(price * quantity) from public.order_items where order_id = p_order_id), 0)
   where id = p_order_id;
$$;

-- Links a customer to an order (customer.orders.push). Returns true when the link is new.
create or replace function public.link_customer_order(p_customer_id uuid, p_order_id uuid)
returns boolean language plpgsql volatile as $$
declare
  v_inserted integer;
begin
  insert into public.customer_orders (customer_id, order_id) values (p_customer_id, p_order_id)
  on conflict do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted > 0;
end;
$$;

-- Creates an order, or — for a dine-in table that already has an open order — appends the
-- items to it as a new batch. Items arrive priced from the menu by the server.
--   p: restaurant_id, is_takeaway, table_id, table_number, customer_id, customer_code,
--      customer_name, customer_phone, customer_count, notes, takeaway_token,
--      waiter_id, waiter_name, items[{menu_item_id,name,price,quantity,notes}]
create or replace function public.place_order(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_restaurant  uuid := (p->>'restaurant_id')::uuid;
  v_takeaway    boolean := coalesce((p->>'is_takeaway')::boolean, false);
  v_table_id    uuid := nullif(p->>'table_id', '')::uuid;
  v_table_no    integer := nullif(p->>'table_number', '')::integer;
  v_customer    uuid := nullif(p->>'customer_id', '')::uuid;
  v_notes       text := coalesce(p->>'notes', '');
  v_order       public.orders%rowtype;
  v_number      integer;
  v_batch       integer;
  v_pos         integer;
  v_token       text;
begin
  if not v_takeaway then
    -- One open order per table: serialise everyone ordering for this table
    perform 1 from public.restaurant_tables where id = v_table_id for update;

    select * into v_order from public.orders
     where restaurant_id = v_restaurant and table_number = v_table_no and status not in ('completed', 'cancelled')
     order by created_at desc limit 1
     for update;

    if found then
      v_batch := coalesce(v_order.batch_count, 1) + 1;
      select coalesce(max(position), -1) + 1 into v_pos from public.order_items where order_id = v_order.id;

      insert into public.order_items (order_id, position, menu_item_id, name, price, quantity, notes, served, added_at, batch_number)
      select v_order.id, v_pos + (e.ord - 1)::integer, nullif(e.i->>'menu_item_id', '')::uuid, e.i->>'name',
             (e.i->>'price')::numeric, (e.i->>'quantity')::integer, coalesce(e.i->>'notes', ''), false, now(), v_batch
        from jsonb_array_elements(p->'items') with ordinality as e(i, ord);

      update public.orders set
        batch_count = v_batch,
        notes = case when v_notes = '' then notes when notes = '' then v_notes else notes || ' | ' || v_notes end,
        -- New food after the table was served: send the order back to the kitchen
        status = case when status in ('served', 'ready') then 'preparing' else status end,
        customer_id = case when v_customer is not null and customer_id is null then v_customer else customer_id end,
        customer_code = case when v_customer is not null and customer_id is null then coalesce(p->>'customer_code', '') else customer_code end
      where id = v_order.id;
      perform public.recalc_order_total(v_order.id);

      if v_customer is not null and public.link_customer_order(v_customer, v_order.id) then
        update public.customers set active_table = v_table_no where id = v_customer;
      end if;

      return jsonb_build_object('order_id', v_order.id, 'created', false);
    end if;
  end if;

  v_number := public.next_order_number(v_restaurant);
  v_token := case when v_takeaway then coalesce(nullif(p->>'takeaway_token', ''), 'TK-' || v_number) else '' end;

  insert into public.orders (
    restaurant_id, order_number, order_type, table_id, table_number, customer_name, customer_phone,
    customer_id, customer_code, takeaway_token, waiter_id, waiter_name, status, customer_count, notes, batch_count
  ) values (
    v_restaurant, v_number, case when v_takeaway then 'takeaway' else 'dine_in' end,
    case when v_takeaway then null else v_table_id end,
    case when v_takeaway then null else v_table_no end,
    coalesce(p->>'customer_name', ''), coalesce(p->>'customer_phone', ''),
    v_customer, coalesce(p->>'customer_code', ''), v_token,
    nullif(p->>'waiter_id', '')::uuid, p->>'waiter_name', 'pending',
    coalesce((p->>'customer_count')::integer, 1), v_notes, 1
  ) returning * into v_order;

  insert into public.order_items (order_id, position, menu_item_id, name, price, quantity, notes, served, added_at, batch_number)
  select v_order.id, (e.ord - 1)::integer, nullif(e.i->>'menu_item_id', '')::uuid, e.i->>'name',
         (e.i->>'price')::numeric, (e.i->>'quantity')::integer, coalesce(e.i->>'notes', ''), false, now(), 1
    from jsonb_array_elements(p->'items') with ordinality as e(i, ord);
  perform public.recalc_order_total(v_order.id);

  if v_customer is not null then
    perform public.link_customer_order(v_customer, v_order.id);
    update public.customers
       set active_table = coalesce(v_table_no, active_table), last_visit = now()
     where id = v_customer;
  end if;

  if not v_takeaway then
    update public.restaurant_tables
       set status = 'occupied', current_order_id = v_order.id,
           customer_count = coalesce((p->>'customer_count')::integer, 1),
           bill_requested = false, bill_requested_at = null
     where id = v_table_id;
  end if;

  return jsonb_build_object('order_id', v_order.id, 'created', true);
end;
$$;

-- Replaces the items of an open order with the merged list the server computed
-- (batch-aware merge in src/server/orders.ts). p_expected_version guards against edits
-- made in between (another waiter, a customer adding food).
--   p: order_id, restaurant_id, expected_version, items[{id?,menu_item_id,name,price,quantity,notes,
--      served,added_at,served_at,batch_number}] (null = unchanged), batch_count, status,
--      last_updated_by_waiter, notes (null = unchanged), customer_count (null = unchanged)
create or replace function public.edit_order(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders
   where id = (p->>'order_id')::uuid and restaurant_id = (p->>'restaurant_id')::uuid
     and status not in ('completed', 'cancelled')
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.version <> (p->>'expected_version')::integer then raise exception 'ORDER_CHANGED'; end if;

  if jsonb_typeof(p->'items') = 'array' then
    delete from public.order_items where order_id = v_order.id;
    insert into public.order_items (id, order_id, position, menu_item_id, name, price, quantity, notes, served, added_at, served_at, batch_number)
    select coalesce(nullif(e.i->>'id', '')::uuid, gen_random_uuid()), v_order.id, (e.ord - 1)::integer,
           nullif(e.i->>'menu_item_id', '')::uuid, e.i->>'name', (e.i->>'price')::numeric, (e.i->>'quantity')::integer,
           coalesce(e.i->>'notes', ''), coalesce((e.i->>'served')::boolean, false),
           coalesce(nullif(e.i->>'added_at', '')::timestamptz, now()), nullif(e.i->>'served_at', '')::timestamptz,
           coalesce((e.i->>'batch_number')::integer, 1)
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

  return jsonb_build_object('order_id', v_order.id);
end;
$$;

-- Manual status change (kitchen / waiter / admin). "completed" only happens through billing.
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

-- "Call for Bill" from the customer's phone.
create or replace function public.request_bill(
  p_order_id uuid, p_payment_preference text, p_requested_reward_id text, p_customer_id uuid, p_customer_code text
) returns jsonb language plpgsql volatile as $$
declare
  v_order public.orders%rowtype;
begin
  update public.orders
     set bill_requested = true,
         bill_requested_at = coalesce(bill_requested_at, now()),
         payment_preference = coalesce(p_payment_preference, ''),
         requested_reward_id = coalesce(p_requested_reward_id, ''),
         customer_id = coalesce(customer_id, p_customer_id),
         customer_code = case when customer_id is null then coalesce(p_customer_code, '') else customer_code end
   where id = p_order_id and status not in ('completed', 'cancelled')
  returning * into v_order;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  if v_order.table_id is not null then
    update public.restaurant_tables
       set bill_requested = true, bill_requested_at = v_order.bill_requested_at
     where id = v_order.table_id;
  end if;
  return jsonb_build_object('order_id', v_order.id);
end;
$$;

-- ─── Billing ────────────────────────────────────────────────────────────────

-- Bills an order (utils/billing.js billOrder): records payment, closes the order, frees the
-- table, redeems the reward and awards the loyalty stamp — all or nothing.
-- Totals are calculated by src/server/billing.ts from the same order version that is locked here.
--   p: order_id, restaurant_id, expected_version, payment_mode, reward_row_id (customer_rewards.id),
--      subtotal, discount_amount, gst_rate, gst_amount, total_amount, award_stamp,
--      billed_by, billed_by_name
create or replace function public.bill_order(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_order        public.orders%rowtype;
  v_customer     public.customers%rowtype;
  v_has_customer boolean := false;
  v_reward       public.customer_rewards%rowtype;
  v_has_reward   boolean := false;
  v_bill_id      uuid;
  v_bill_number  integer;
  v_old_stamps   integer := 0;
  v_stamp        integer := 0;
  v_unlocked     jsonb := '[]'::jsonb;
begin
  -- Claim the order so two staff members can't bill it at the same time
  select * into v_order from public.orders
   where id = (p->>'order_id')::uuid and restaurant_id = (p->>'restaurant_id')::uuid
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status in ('completed', 'cancelled') then raise exception 'ALREADY_BILLED'; end if;
  if v_order.version <> (p->>'expected_version')::integer then raise exception 'ORDER_CHANGED'; end if;
  if not exists (select 1 from public.order_items where order_id = v_order.id) then raise exception 'NO_ITEMS'; end if;
  if exists (select 1 from public.bills where order_id = v_order.id) then raise exception 'BILL_EXISTS'; end if;

  if v_order.customer_id is not null then
    select * into v_customer from public.customers where id = v_order.customer_id for update;
    v_has_customer := found;
  end if;

  if nullif(p->>'reward_row_id', '') is not null then
    if not v_has_customer then raise exception 'REWARD_NEEDS_CUSTOMER'; end if;
    select * into v_reward from public.customer_rewards
     where id = (p->>'reward_row_id')::uuid and customer_id = v_customer.id and status = 'available'
     for update;
    if not found then raise exception 'REWARD_UNAVAILABLE'; end if;
    v_has_reward := true;
  end if;

  v_bill_number := public.next_bill_number(v_order.restaurant_id);

  insert into public.bills (
    restaurant_id, bill_number, order_id, order_number, order_type, table_number, customer_name, customer_phone,
    customer_id, takeaway_token, subtotal, discount_amount,
    applied_reward_id, applied_reward_title, applied_reward_type, applied_reward_discount,
    gst_rate, gst_amount, total_amount, payment_mode, payment_status, customer_count, billed_by, billed_by_name, stamp_awarded
  ) values (
    v_order.restaurant_id, v_bill_number, v_order.id, v_order.order_number,
    case when v_order.order_type = 'takeaway' then 'takeaway' else 'dine_in' end,
    v_order.table_number,
    coalesce(nullif(v_order.customer_name, ''), case when v_has_customer then v_customer.name end, ''),
    coalesce(nullif(v_order.customer_phone, ''), case when v_has_customer then v_customer.phone end, ''),
    case when v_has_customer then v_customer.id end,
    coalesce(v_order.takeaway_token, ''),
    (p->>'subtotal')::numeric, (p->>'discount_amount')::numeric,
    case when v_has_reward then v_reward.reward_id end,
    case when v_has_reward then v_reward.title end,
    case when v_has_reward then v_reward.reward_type end,
    case when v_has_reward then (p->>'discount_amount')::numeric else 0 end,
    (p->>'gst_rate')::numeric, (p->>'gst_amount')::numeric, (p->>'total_amount')::numeric,
    p->>'payment_mode', 'paid', coalesce(v_order.customer_count, 1),
    nullif(p->>'billed_by', '')::uuid, coalesce(p->>'billed_by_name', ''), false
  ) returning id into v_bill_id;

  insert into public.bill_items (bill_id, position, name, quantity, price, total)
  select v_bill_id, row_number() over (order by position) - 1, name, quantity, price, price * quantity
    from public.order_items where order_id = v_order.id;

  -- Loyalty: redeem the reward and award a stamp when the bill meets the minimum spend
  if v_has_customer then
    v_old_stamps := coalesce(v_customer.total_stamps, 0);
    if v_has_reward then
      update public.customer_rewards set status = 'redeemed', redeemed_at = now(), order_id = v_order.id where id = v_reward.id;
    end if;
    if coalesce((p->>'award_stamp')::boolean, false) then
      v_stamp := 1;
    end if;
    update public.customers
       set total_stamps = v_old_stamps + v_stamp, active_table = null, last_visit = now()
     where id = v_customer.id;
    update public.bills set stamp_awarded = v_stamp > 0 where id = v_bill_id;
    perform public.link_customer_order(v_customer.id, v_order.id);
    perform public.sync_customer_rewards(v_customer.id);
    if v_stamp > 0 then
      select coalesce(jsonb_agg(title order by position), '[]'::jsonb) into v_unlocked
        from public.customer_rewards
       where customer_id = v_customer.id and status = 'available' and required_stamps > v_old_stamps;
    end if;
  end if;

  update public.orders set
    status = 'completed',
    bill_requested = false,
    applied_reward_id = case when v_has_reward then v_reward.reward_id else applied_reward_id end,
    applied_reward_title = case when v_has_reward then v_reward.title else applied_reward_title end,
    applied_reward_type = case when v_has_reward then v_reward.reward_type else applied_reward_type end,
    applied_reward_discount = case when v_has_reward then (p->>'discount_amount')::numeric else applied_reward_discount end
  where id = v_order.id;

  if v_order.table_id is not null then
    update public.restaurant_tables
       set status = 'available', current_order_id = null, customer_count = 0, bill_requested = false, bill_requested_at = null
     where id = v_order.table_id and restaurant_id = v_order.restaurant_id and current_order_id = v_order.id;
  end if;

  return jsonb_build_object(
    'bill_id', v_bill_id,
    'stamp_earned', v_stamp,
    'customer_id', case when v_has_customer then v_customer.id end,
    'customer_total_stamps', case when v_has_customer then v_old_stamps + v_stamp end,
    'newly_unlocked', v_unlocked
  );
end;
$$;

-- ─── Reports ────────────────────────────────────────────────────────────────

create or replace function public.report_daily(p_restaurant_id uuid, p_start timestamptz, p_end timestamptz)
returns jsonb language sql stable as $$
  with b as (
    select * from public.bills where restaurant_id = p_restaurant_id and created_at >= p_start and created_at < p_end
  ),
  items as (
    select bi.name, sum(bi.quantity)::numeric as quantity, sum(bi.total) as revenue,
           min(b.created_at) as first_at, min(bi.position) as first_pos
      from public.bill_items bi join b on b.id = bi.bill_id
     group by bi.name
  )
  select jsonb_build_object(
    'totalRevenue', coalesce((select sum(total_amount) from b), 0),
    'totalDiscount', coalesce((select sum(discount_amount) from b), 0),
    'totalGst', coalesce((select sum(gst_amount) from b), 0),
    'totalOrders', (select count(*) from public.orders where restaurant_id = p_restaurant_id and created_at >= p_start and created_at < p_end),
    'completedOrders', (select count(*) from b),
    'topItems', coalesce((
      select jsonb_agg(jsonb_build_object('name', name, 'quantity', quantity, 'revenue', revenue) order by quantity desc, first_at, first_pos)
        from (select * from items order by quantity desc, first_at, first_pos limit 5) t
    ), '[]'::jsonb),
    'paymentBreakdown', jsonb_build_object(
      'cash', coalesce((select sum(total_amount) from b where payment_mode = 'cash'), 0),
      'upi', coalesce((select sum(total_amount) from b where payment_mode = 'upi'), 0),
      'card', coalesce((select sum(total_amount) from b where payment_mode = 'card'), 0)
    )
  );
$$;

-- Revenue and bill count per calendar month, using the restaurant's local time.
create or replace function public.report_monthly(p_restaurant_id uuid, p_year integer, p_tz text)
returns jsonb language sql stable as $$
  with months as (
    select m, (make_timestamp(p_year, m, 1, 0, 0, 0) at time zone p_tz) as start_at,
           ((make_timestamp(p_year, m, 1, 0, 0, 0) + interval '1 month') at time zone p_tz) as end_at
      from generate_series(1, 12) as m
  )
  select jsonb_agg(jsonb_build_object(
           'month', trim(to_char(make_date(p_year, months.m, 1), 'Month')),
           'revenue', coalesce((select sum(total_amount) from public.bills b
                                 where b.restaurant_id = p_restaurant_id and b.created_at >= months.start_at and b.created_at < months.end_at), 0),
           'orders', (select count(*) from public.bills b
                       where b.restaurant_id = p_restaurant_id and b.created_at >= months.start_at and b.created_at < months.end_at)
         ) order by months.m)
    from months;
$$;

create or replace function public.report_dashboard(p_restaurant_id uuid, p_start timestamptz, p_end timestamptz)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'todayRevenue', coalesce((select sum(total_amount) from public.bills where restaurant_id = p_restaurant_id and created_at >= p_start and created_at < p_end), 0),
    'todayOrders', (select count(*) from public.orders where restaurant_id = p_restaurant_id and created_at >= p_start and created_at < p_end),
    'todayBills', (select count(*) from public.bills where restaurant_id = p_restaurant_id and created_at >= p_start and created_at < p_end),
    'activeOrders', (select count(*) from public.orders where restaurant_id = p_restaurant_id and status not in ('completed', 'cancelled')),
    'pendingOrders', (select count(*) from public.orders where restaurant_id = p_restaurant_id and status = 'pending')
  );
$$;

-- Admin customer directory: ids in display order plus the summary statistics.
create or replace function public.customer_directory(p_restaurant_id uuid, p_search text, p_filter text, p_limit integer)
returns jsonb language sql stable as $$
  with scoped as (
    select * from public.customers c where c.restaurant_id is not distinct from p_restaurant_id or c.restaurant_id is null
  ),
  matched as (
    select c.id, c.last_visit, c.created_at from scoped c
     where (coalesce(p_search, '') = ''
            or c.name ilike '%' || p_search || '%' escape '\'
            or c.phone ilike '%' || p_search || '%' escape '\'
            or c.customer_code ilike '%' || p_search || '%' escape '\')
       and (p_filter is distinct from 'active' or c.active_table is not null)
       and (p_filter is distinct from 'rewards' or exists (select 1 from public.customer_rewards r where r.customer_id = c.id and r.status = 'available'))
     order by c.last_visit desc, c.created_at desc
     limit p_limit
  )
  select jsonb_build_object(
    'ids', coalesce((select jsonb_agg(id order by last_visit desc, created_at desc) from matched), '[]'::jsonb),
    'stats', jsonb_build_object(
      'totalCustomers', (select count(*) from scoped),
      'totalStampsAwarded', coalesce((select sum(total_stamps) from scoped), 0),
      'activeDineInCustomers', (select count(*) from scoped where active_table is not null),
      'customersWithAvailableRewards', (select count(*) from scoped c where exists (
        select 1 from public.customer_rewards r where r.customer_id = c.id and r.status = 'available'))
    )
  );
$$;

-- ─── Lock down: only the server (service role) may call these ───────────────

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in (
         'next_counter', 'next_order_number', 'next_bill_number', 'next_customer_code', 'hit_rate_limit',
         'get_or_create_loyalty_settings', 'get_or_create_default_categories', 'sync_customer_rewards',
         'customer_check_in', 'add_customer_stamps', 'update_loyalty_settings', 'recalc_order_total',
         'link_customer_order', 'place_order', 'edit_order', 'update_order_status', 'request_bill',
         'bill_order', 'report_daily', 'report_monthly', 'report_dashboard', 'customer_directory',
         'set_updated_at', 'bump_order_version'
       )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end;
$$;

-- ======================================================================
-- 20261028000003_rls_realtime.sql
-- ======================================================================
-- SRMS — Row Level Security and Realtime authorization.
-- Safe to run more than once.
--
-- Access model
--   * All writes go through the Next.js server (Route Handlers), which checks the staff
--     role / customer session first and then uses the service-role key. There are NO
--     insert/update/delete policies, so the public anon key and staff JWTs cannot modify
--     anything directly.
--   * Signed-in, active staff may read their own restaurant's rows, limited by role the
--     same way the original API limited them (bills: admin only; customers: admin + waiter;
--     staff list: admin, or your own profile).
--   * Customers (QR ordering) never get direct table access; they only use the API.

-- ─── Who is the caller? ─────────────────────────────────────────────────────

create or replace function public.current_staff_restaurant_id()
returns uuid language sql stable security definer set search_path = public as $$
  select s.restaurant_id
    from public.staff s join public.restaurants r on r.id = s.restaurant_id
   where s.id = auth.uid() and s.active and r.active;
$$;

create or replace function public.current_staff_role()
returns text language sql stable security definer set search_path = public as $$
  select s.role
    from public.staff s join public.restaurants r on r.id = s.restaurant_id
   where s.id = auth.uid() and s.active and r.active;
$$;

revoke all on function public.current_staff_restaurant_id() from public, anon;
revoke all on function public.current_staff_role() from public, anon;
grant execute on function public.current_staff_restaurant_id() to authenticated, service_role;
grant execute on function public.current_staff_role() to authenticated, service_role;

-- ─── Enable RLS everywhere ──────────────────────────────────────────────────

alter table public.restaurants        enable row level security;
alter table public.staff              enable row level security;
alter table public.restaurant_tables  enable row level security;
alter table public.categories         enable row level security;
alter table public.menu_items         enable row level security;
alter table public.customers          enable row level security;
alter table public.customer_rewards   enable row level security;
alter table public.customer_orders    enable row level security;
alter table public.loyalty_settings   enable row level security;
alter table public.loyalty_milestones enable row level security;
alter table public.orders             enable row level security;
alter table public.order_items        enable row level security;
alter table public.bills              enable row level security;
alter table public.bill_items         enable row level security;
alter table public.counters           enable row level security;
alter table public.rate_limits        enable row level security;
alter table public.realtime_topics    enable row level security;

-- ─── Read policies for signed-in staff ──────────────────────────────────────

drop policy if exists "staff read own restaurant" on public.restaurants;
create policy "staff read own restaurant" on public.restaurants
  for select to authenticated using (id = public.current_staff_restaurant_id());

drop policy if exists "admin reads staff, others read self" on public.staff;
create policy "admin reads staff, others read self" on public.staff
  for select to authenticated using (
    restaurant_id = public.current_staff_restaurant_id()
    and (public.current_staff_role() = 'admin' or id = auth.uid())
  );

drop policy if exists "staff read tables" on public.restaurant_tables;
create policy "staff read tables" on public.restaurant_tables
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

drop policy if exists "staff read categories" on public.categories;
create policy "staff read categories" on public.categories
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

drop policy if exists "staff read menu" on public.menu_items;
create policy "staff read menu" on public.menu_items
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

drop policy if exists "staff read orders" on public.orders;
create policy "staff read orders" on public.orders
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

drop policy if exists "staff read order items" on public.order_items;
create policy "staff read order items" on public.order_items
  for select to authenticated using (
    exists (select 1 from public.orders o where o.id = order_id and o.restaurant_id = public.current_staff_restaurant_id())
  );

drop policy if exists "admin and waiter read customers" on public.customers;
create policy "admin and waiter read customers" on public.customers
  for select to authenticated using (
    restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() in ('admin', 'waiter')
  );

drop policy if exists "admin and waiter read customer rewards" on public.customer_rewards;
create policy "admin and waiter read customer rewards" on public.customer_rewards
  for select to authenticated using (
    public.current_staff_role() in ('admin', 'waiter')
    and exists (select 1 from public.customers c where c.id = customer_id and c.restaurant_id = public.current_staff_restaurant_id())
  );

drop policy if exists "admin and waiter read customer orders" on public.customer_orders;
create policy "admin and waiter read customer orders" on public.customer_orders
  for select to authenticated using (
    public.current_staff_role() in ('admin', 'waiter')
    and exists (select 1 from public.customers c where c.id = customer_id and c.restaurant_id = public.current_staff_restaurant_id())
  );

drop policy if exists "staff read loyalty settings" on public.loyalty_settings;
create policy "staff read loyalty settings" on public.loyalty_settings
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

drop policy if exists "staff read loyalty milestones" on public.loyalty_milestones;
create policy "staff read loyalty milestones" on public.loyalty_milestones
  for select to authenticated using (
    exists (select 1 from public.loyalty_settings s where s.id = settings_id and s.restaurant_id = public.current_staff_restaurant_id())
  );

drop policy if exists "admin reads bills" on public.bills;
create policy "admin reads bills" on public.bills
  for select to authenticated using (
    restaurant_id = public.current_staff_restaurant_id() and public.current_staff_role() = 'admin'
  );

drop policy if exists "admin reads bill items" on public.bill_items;
create policy "admin reads bill items" on public.bill_items
  for select to authenticated using (
    public.current_staff_role() = 'admin'
    and exists (select 1 from public.bills b where b.id = bill_id and b.restaurant_id = public.current_staff_restaurant_id())
  );

-- counters, rate_limits, realtime_topics: no policies → server only.

-- ─── Realtime (Broadcast) authorization ─────────────────────────────────────
-- The server publishes events (new-order, order-status-updated, bill-requested…) to
-- private Broadcast channels. Nobody but the server can publish (no INSERT policy).
--   staff-<restaurantId>   every signed-in, active staff member of that restaurant
--   public-<restaurantId>  menu / category / loyalty-program changes (public data)
--   cust-… / table-…       unguessable topics handed to a checked-in customer's browser

-- RLS is already enabled on realtime.messages in every Supabase project.

drop policy if exists "srms staff receive restaurant events" on realtime.messages;
create policy "srms staff receive restaurant events" on realtime.messages
  for select to authenticated using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'staff-' || public.current_staff_restaurant_id()::text
  );

drop policy if exists "srms anyone receives public restaurant events" on realtime.messages;
create policy "srms anyone receives public restaurant events" on realtime.messages
  for select to anon, authenticated using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() like 'public-%'
  );

create or replace function public.realtime_topic_granted(p_topic text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.realtime_topics t where t.topic = p_topic and t.expires_at > now());
$$;
revoke all on function public.realtime_topic_granted(text) from public;
grant execute on function public.realtime_topic_granted(text) to anon, authenticated, service_role;

drop policy if exists "srms customers receive their table events" on realtime.messages;
create policy "srms customers receive their table events" on realtime.messages
  for select to anon, authenticated using (
    realtime.messages.extension = 'broadcast'
    and (realtime.topic() like 'cust-%' or realtime.topic() like 'table-%')
    and public.realtime_topic_granted(realtime.topic())
  );

-- ======================================================================
-- 20261028000004_daily_bill_number.sql
-- ======================================================================
-- SRMS — day-wise bill numbers.
-- Adds bills.daily_bill_number (1, 2, 3… restarting every day) and updates bill_order to
-- fill it in. Safe to run more than once.

alter table public.bills add column if not exists daily_bill_number integer;

create or replace function public.bill_order(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_order        public.orders%rowtype;
  v_customer     public.customers%rowtype;
  v_has_customer boolean := false;
  v_reward       public.customer_rewards%rowtype;
  v_has_reward   boolean := false;
  v_bill_id      uuid;
  v_bill_number  integer;
  v_daily_number integer;
  v_old_stamps   integer := 0;
  v_stamp        integer := 0;
  v_unlocked     jsonb := '[]'::jsonb;
begin
  -- Claim the order so two staff members can't bill it at the same time
  select * into v_order from public.orders
   where id = (p->>'order_id')::uuid and restaurant_id = (p->>'restaurant_id')::uuid
   for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status in ('completed', 'cancelled') then raise exception 'ALREADY_BILLED'; end if;
  if v_order.version <> (p->>'expected_version')::integer then raise exception 'ORDER_CHANGED'; end if;
  if not exists (select 1 from public.order_items where order_id = v_order.id) then raise exception 'NO_ITEMS'; end if;
  if exists (select 1 from public.bills where order_id = v_order.id) then raise exception 'BILL_EXISTS'; end if;

  if v_order.customer_id is not null then
    select * into v_customer from public.customers where id = v_order.customer_id for update;
    v_has_customer := found;
  end if;

  if nullif(p->>'reward_row_id', '') is not null then
    if not v_has_customer then raise exception 'REWARD_NEEDS_CUSTOMER'; end if;
    select * into v_reward from public.customer_rewards
     where id = (p->>'reward_row_id')::uuid and customer_id = v_customer.id and status = 'available'
     for update;
    if not found then raise exception 'REWARD_UNAVAILABLE'; end if;
    v_has_reward := true;
  end if;

  v_bill_number := public.next_bill_number(v_order.restaurant_id);
  -- Day-wise bill number printed on the receipt: starts again from 1 every day
  -- (the day is the restaurant's local date, sent by the server as bill_day = YYYY-MM-DD)
  v_daily_number := public.next_counter(
    'bill-day:' || v_order.restaurant_id || ':' || coalesce(nullif(p->>'bill_day', ''), to_char(now(), 'YYYY-MM-DD')),
    0
  )::integer;

  insert into public.bills (
    restaurant_id, bill_number, daily_bill_number, order_id, order_number, order_type, table_number, customer_name, customer_phone,
    customer_id, takeaway_token, subtotal, discount_amount,
    applied_reward_id, applied_reward_title, applied_reward_type, applied_reward_discount,
    gst_rate, gst_amount, total_amount, payment_mode, payment_status, customer_count, billed_by, billed_by_name, stamp_awarded
  ) values (
    v_order.restaurant_id, v_bill_number, v_daily_number, v_order.id, v_order.order_number,
    case when v_order.order_type = 'takeaway' then 'takeaway' else 'dine_in' end,
    v_order.table_number,
    coalesce(nullif(v_order.customer_name, ''), case when v_has_customer then v_customer.name end, ''),
    coalesce(nullif(v_order.customer_phone, ''), case when v_has_customer then v_customer.phone end, ''),
    case when v_has_customer then v_customer.id end,
    coalesce(v_order.takeaway_token, ''),
    (p->>'subtotal')::numeric, (p->>'discount_amount')::numeric,
    case when v_has_reward then v_reward.reward_id end,
    case when v_has_reward then v_reward.title end,
    case when v_has_reward then v_reward.reward_type end,
    case when v_has_reward then (p->>'discount_amount')::numeric else 0 end,
    (p->>'gst_rate')::numeric, (p->>'gst_amount')::numeric, (p->>'total_amount')::numeric,
    p->>'payment_mode', 'paid', coalesce(v_order.customer_count, 1),
    nullif(p->>'billed_by', '')::uuid, coalesce(p->>'billed_by_name', ''), false
  ) returning id into v_bill_id;

  insert into public.bill_items (bill_id, position, name, quantity, price, total)
  select v_bill_id, row_number() over (order by position) - 1, name, quantity, price, price * quantity
    from public.order_items where order_id = v_order.id;

  -- Loyalty: redeem the reward and award a stamp when the bill meets the minimum spend
  if v_has_customer then
    v_old_stamps := coalesce(v_customer.total_stamps, 0);
    if v_has_reward then
      update public.customer_rewards set status = 'redeemed', redeemed_at = now(), order_id = v_order.id where id = v_reward.id;
    end if;
    if coalesce((p->>'award_stamp')::boolean, false) then
      v_stamp := 1;
    end if;
    update public.customers
       set total_stamps = v_old_stamps + v_stamp, active_table = null, last_visit = now()
     where id = v_customer.id;
    update public.bills set stamp_awarded = v_stamp > 0 where id = v_bill_id;
    perform public.link_customer_order(v_customer.id, v_order.id);
    perform public.sync_customer_rewards(v_customer.id);
    if v_stamp > 0 then
      select coalesce(jsonb_agg(title order by position), '[]'::jsonb) into v_unlocked
        from public.customer_rewards
       where customer_id = v_customer.id and status = 'available' and required_stamps > v_old_stamps;
    end if;
  end if;

  update public.orders set
    status = 'completed',
    bill_requested = false,
    applied_reward_id = case when v_has_reward then v_reward.reward_id else applied_reward_id end,
    applied_reward_title = case when v_has_reward then v_reward.title else applied_reward_title end,
    applied_reward_type = case when v_has_reward then v_reward.reward_type else applied_reward_type end,
    applied_reward_discount = case when v_has_reward then (p->>'discount_amount')::numeric else applied_reward_discount end
  where id = v_order.id;

  if v_order.table_id is not null then
    update public.restaurant_tables
       set status = 'available', current_order_id = null, customer_count = 0, bill_requested = false, bill_requested_at = null
     where id = v_order.table_id and restaurant_id = v_order.restaurant_id and current_order_id = v_order.id;
  end if;

  return jsonb_build_object(
    'bill_id', v_bill_id,
    'stamp_earned', v_stamp,
    'customer_id', case when v_has_customer then v_customer.id end,
    'customer_total_stamps', case when v_has_customer then v_old_stamps + v_stamp end,
    'newly_unlocked', v_unlocked
  );
end;
$$;

revoke all on function public.bill_order(jsonb) from public, anon, authenticated;
grant execute on function public.bill_order(jsonb) to service_role;

-- ======================================================================
-- 20261029000005_table_visits.sql
-- ======================================================================
-- SRMS — table visits. Safe to run more than once.
-- 1. An order from a guest's phone on a free table waits for a waiter's Accept
--    (status "awaiting"); the kitchen only gets it once it is accepted.
-- 2. Index to find the latest bill of a table quickly: a bill generated after a guest
--    checked in ends that guest's visit (menu and rewards only, logged out 2 hours later).

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in ('awaiting', 'pending', 'accepted', 'preparing', 'ready', 'served', 'completed', 'cancelled', 'placed'));

create index if not exists bills_restaurant_table_created_idx
  on public.bills (restaurant_id, table_number, created_at desc);

-- Same as before, plus p.needs_approval: a NEW order starts as "awaiting" instead of "pending".
-- Items added to an open order keep that order's status (an awaiting order stays awaiting).
create or replace function public.place_order(p jsonb)
returns jsonb language plpgsql volatile as $$
declare
  v_restaurant  uuid := (p->>'restaurant_id')::uuid;
  v_takeaway    boolean := coalesce((p->>'is_takeaway')::boolean, false);
  v_table_id    uuid := nullif(p->>'table_id', '')::uuid;
  v_table_no    integer := nullif(p->>'table_number', '')::integer;
  v_customer    uuid := nullif(p->>'customer_id', '')::uuid;
  v_notes       text := coalesce(p->>'notes', '');
  v_awaiting    boolean := coalesce((p->>'needs_approval')::boolean, false);
  v_order       public.orders%rowtype;
  v_number      integer;
  v_batch       integer;
  v_pos         integer;
  v_token       text;
begin
  if not v_takeaway then
    -- One open order per table: serialise everyone ordering for this table
    perform 1 from public.restaurant_tables where id = v_table_id for update;

    select * into v_order from public.orders
     where restaurant_id = v_restaurant and table_number = v_table_no and status not in ('completed', 'cancelled')
     order by created_at desc limit 1
     for update;

    if found then
      v_batch := coalesce(v_order.batch_count, 1) + 1;
      select coalesce(max(position), -1) + 1 into v_pos from public.order_items where order_id = v_order.id;

      insert into public.order_items (order_id, position, menu_item_id, name, price, quantity, notes, served, added_at, batch_number)
      select v_order.id, v_pos + (e.ord - 1)::integer, nullif(e.i->>'menu_item_id', '')::uuid, e.i->>'name',
             (e.i->>'price')::numeric, (e.i->>'quantity')::integer, coalesce(e.i->>'notes', ''), false, now(), v_batch
        from jsonb_array_elements(p->'items') with ordinality as e(i, ord);

      update public.orders set
        batch_count = v_batch,
        notes = case when v_notes = '' then notes when notes = '' then v_notes else notes || ' | ' || v_notes end,
        -- New food after the table was served: send the order back to the kitchen
        status = case when status in ('served', 'ready') then 'preparing' else status end,
        customer_id = case when v_customer is not null and customer_id is null then v_customer else customer_id end,
        customer_code = case when v_customer is not null and customer_id is null then coalesce(p->>'customer_code', '') else customer_code end
      where id = v_order.id;
      perform public.recalc_order_total(v_order.id);

      if v_customer is not null and public.link_customer_order(v_customer, v_order.id) then
        update public.customers set active_table = v_table_no where id = v_customer;
      end if;

      return jsonb_build_object('order_id', v_order.id, 'created', false);
    end if;
  end if;

  v_number := public.next_order_number(v_restaurant);
  v_token := case when v_takeaway then coalesce(nullif(p->>'takeaway_token', ''), 'TK-' || v_number) else '' end;

  insert into public.orders (
    restaurant_id, order_number, order_type, table_id, table_number, customer_name, customer_phone,
    customer_id, customer_code, takeaway_token, waiter_id, waiter_name, status, customer_count, notes, batch_count
  ) values (
    v_restaurant, v_number, case when v_takeaway then 'takeaway' else 'dine_in' end,
    case when v_takeaway then null else v_table_id end,
    case when v_takeaway then null else v_table_no end,
    coalesce(p->>'customer_name', ''), coalesce(p->>'customer_phone', ''),
    v_customer, coalesce(p->>'customer_code', ''), v_token,
    nullif(p->>'waiter_id', '')::uuid, p->>'waiter_name',
    case when v_awaiting and not v_takeaway then 'awaiting' else 'pending' end,
    coalesce((p->>'customer_count')::integer, 1), v_notes, 1
  ) returning * into v_order;

  insert into public.order_items (order_id, position, menu_item_id, name, price, quantity, notes, served, added_at, batch_number)
  select v_order.id, (e.ord - 1)::integer, nullif(e.i->>'menu_item_id', '')::uuid, e.i->>'name',
         (e.i->>'price')::numeric, (e.i->>'quantity')::integer, coalesce(e.i->>'notes', ''), false, now(), 1
    from jsonb_array_elements(p->'items') with ordinality as e(i, ord);
  perform public.recalc_order_total(v_order.id);

  if v_customer is not null then
    perform public.link_customer_order(v_customer, v_order.id);
    update public.customers
       set active_table = coalesce(v_table_no, active_table), last_visit = now()
     where id = v_customer;
  end if;

  if not v_takeaway then
    update public.restaurant_tables
       set status = 'occupied', current_order_id = v_order.id,
           customer_count = coalesce((p->>'customer_count')::integer, 1),
           bill_requested = false, bill_requested_at = null
     where id = v_table_id;
  end if;

  return jsonb_build_object('order_id', v_order.id, 'created', true);
end;
$$;

revoke all on function public.place_order(jsonb) from public, anon, authenticated;
grant execute on function public.place_order(jsonb) to service_role;

-- ======================================================================
-- 20261102000006_order_cancellations.sql
-- ======================================================================
-- SRMS — cancelled dishes. Safe to run more than once.
-- Every dish a waiter or admin cancels (or removes while editing an order) is recorded here:
-- which order, dish, quantity, price, reason, who did it and when. The dish itself is removed
-- from the order, so it never reaches the bill.

create table if not exists public.order_cancellations (
  id                 uuid primary key default gen_random_uuid(),
  restaurant_id      uuid not null references public.restaurants (id) on delete cascade,
  order_id           uuid references public.orders (id) on delete cascade,
  order_number       integer,
  table_number       integer,
  item_name          text not null,
  quantity           integer not null check (quantity > 0),
  price              numeric(12,2) not null default 0,
  was_served         boolean not null default false,
  whole_order        boolean not null default false,
  reason             text not null default '',
  cancelled_by       uuid references public.staff (id) on delete set null,
  cancelled_by_name  text not null default '',
  created_at         timestamptz not null default now()
);
create index if not exists order_cancellations_order_idx on public.order_cancellations (order_id);
create index if not exists order_cancellations_restaurant_created_idx on public.order_cancellations (restaurant_id, created_at desc);

-- Staff of the restaurant can read them; nobody writes with the public keys (the server does)
alter table public.order_cancellations enable row level security;
drop policy if exists "staff read cancellations" on public.order_cancellations;
create policy "staff read cancellations" on public.order_cancellations
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());
revoke insert, update, delete on public.order_cancellations from anon, authenticated;
grant select on public.order_cancellations to authenticated;

-- ======================================================================
-- 20261103000007_manager_role.sql
-- ======================================================================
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

-- ======================================================================
-- 20261107000008_queue_manager.sql
-- ======================================================================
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

-- ======================================================================
-- 20261107000009_merge_tables.sql
-- ======================================================================
-- SRMS — Merge tables for one family (Queue Manager). Safe to run more than once.
-- A big party can be given 2, 3 or more tables. The first table is the "main" one: the waiter
-- takes the order there as usual. The other tables stay "reserved" with merged_into = the main
-- table's number, and are freed automatically when the main table's order is billed or cancelled.

-- 1. A waiting guest can hold several tables
alter table public.waitlist add column if not exists table_numbers integer[] not null default '{}';
update public.waitlist set table_numbers = array[table_number]
 where table_number is not null and table_numbers = '{}';

-- 2. A table joined to another one
alter table public.restaurant_tables add column if not exists merged_into integer;

-- Any table that stops being "reserved" is no longer joined to anything
create or replace function public.restaurant_tables_clear_merge()
returns trigger language plpgsql as $$
begin
  if new.status <> 'reserved' then
    new.merged_into := null;
  end if;
  return new;
end $$;

drop trigger if exists restaurant_tables_clear_merge on public.restaurant_tables;
create trigger restaurant_tables_clear_merge before update on public.restaurant_tables
  for each row execute function public.restaurant_tables_clear_merge();

-- When the main table's order closes (billed or cancelled), free the tables joined to it
create or replace function public.restaurant_tables_release_merged()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.current_order_id is not null and new.current_order_id is null then
    update public.restaurant_tables
       set status = 'available'
     where restaurant_id = new.restaurant_id
       and merged_into = new.table_number
       and status = 'reserved'
       and current_order_id is null;
  end if;
  return null;
end $$;

drop trigger if exists restaurant_tables_release_merged on public.restaurant_tables;
create trigger restaurant_tables_release_merged after update of current_order_id on public.restaurant_tables
  for each row execute function public.restaurant_tables_release_merged();

-- ======================================================================
-- 20261117000010_table_sections.sql
-- ======================================================================
-- SRMS — AC / Non-AC table sections and "1.1"-style table numbers. Safe to run more than once.
--
-- Table numbers stay whole numbers inside the database (orders, bills, QR codes and the queue
-- all use them), and the app shows them in the restaurant's own style:
--   table_number 101  -> "1.1"     (block 1, table 1)
--   table_number 1102 -> "11.2"    (block 11, table 2)
--   table_number 7    -> "7"       (numbers below 100 show as they are)
-- See src/lib/tables.js.

alter table public.restaurant_tables add column if not exists section text not null default 'ac';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'restaurant_tables_section_check') then
    alter table public.restaurant_tables
      add constraint restaurant_tables_section_check check (section in ('ac', 'non_ac'));
  end if;
end $$;

notify pgrst, 'reload schema';

-- ======================================================================
-- 20261117000011_merge_tables_staff.sql
-- ======================================================================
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

-- ======================================================================
-- 20261117000012_bill_discounts.sql
-- ======================================================================
-- SRMS — Bill discounts. Safe to run more than once.
--
-- 1. A bill remembers how its discount was given: 10 % or ₹100, and why (e.g. "Friend",
--    "Eid offer"). bills.discount_amount (already there) stays the rupee amount taken off the
--    food amount BEFORE GST.
-- 2. discount_days: a % discount set in Settings for a date (e.g. 15 % on Eid). On that date
--    every bill starts with this discount; the cashier can change or remove it on a bill.

alter table public.bills add column if not exists discount_type   text not null default '';
alter table public.bills add column if not exists discount_value  numeric(12,2) not null default 0;
alter table public.bills add column if not exists discount_reason text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bills_discount_type_check') then
    alter table public.bills add constraint bills_discount_type_check check (discount_type in ('', 'percent', 'amount'));
  end if;
end $$;

create table if not exists public.discount_days (
  id             uuid primary key default gen_random_uuid(),
  restaurant_id  uuid not null references public.restaurants (id) on delete cascade,
  day            date not null,
  percent        numeric(5,2) not null check (percent > 0 and percent <= 100),
  reason         text not null default '',
  created_by     uuid references public.staff (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (restaurant_id, day)
);

alter table public.discount_days enable row level security;
drop policy if exists "staff read discount days" on public.discount_days;
create policy "staff read discount days" on public.discount_days
  for select to authenticated using (restaurant_id = public.current_staff_restaurant_id());

notify pgrst, 'reload schema';

-- ======================================================================
-- 20261117000013_discount_date_range.sql
-- ======================================================================
-- SRMS — Discount offers run over a date range (From – To, both days included). Safe to run more than once.
-- discount_days.day is the first day ("From"), end_day the last day ("To").

alter table public.discount_days add column if not exists end_day date;
update public.discount_days set end_day = day where end_day is null;
alter table public.discount_days alter column end_day set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'discount_days_range_check') then
    alter table public.discount_days add constraint discount_days_range_check check (end_day >= day);
  end if;
end $$;

create index if not exists discount_days_range_idx on public.discount_days (restaurant_id, day, end_day);

notify pgrst, 'reload schema';

-- Check: should show the end_day column
select column_name from information_schema.columns where table_name = 'discount_days' and column_name = 'end_day';

-- ======================================================================
-- 20261118000014_guest_page_links.sql
-- ======================================================================
-- SRMS — Links on the guest page the table QR opens (/welcome). Safe to run more than once.
-- Edited by the admin in Settings → Guest Page (Table QR).

alter table public.restaurants add column if not exists wifi_name         text not null default '';
alter table public.restaurants add column if not exists wifi_password     text not null default '';
alter table public.restaurants add column if not exists instagram_url     text not null default '';
alter table public.restaurants add column if not exists whatsapp_number   text not null default '';
alter table public.restaurants add column if not exists google_review_url text not null default '';

notify pgrst, 'reload schema';

-- ======================================================================
-- 20261121000015_order_from_merged_tables.sql
-- ======================================================================
-- SRMS — Order from any merged table. Safe to run more than once.
--
-- Merged tables share ONE order and ONE bill (on the main table), but captains can order from
-- any of them. Each dish remembers the table it was ordered for, so the kitchen knows where to
-- serve it; the bill lists every merged table ("Table No: 1.2 + 11.1").
--
-- order_items.table_number : table the dish is for (null = the order's own / main table)
-- bills.joined_tables      : the tables that were merged into the billed table

alter table public.order_items add column if not exists table_number integer;
alter table public.bills add column if not exists joined_tables integer[] not null default '{}';

notify pgrst, 'reload schema';

-- Check: should list joined_tables and table_number
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'order_items' and column_name = 'table_number') or (table_name = 'bills' and column_name = 'joined_tables'));

-- ======================================================================
-- 20261121000016_kot_printing.sql
-- ======================================================================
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

-- ======================================================================
-- 20261123000017_order_request_keys.sql
-- ======================================================================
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

-- ======================================================================
-- 20261124000018_kitchen_mode.sql
-- ======================================================================
-- SRMS — Kitchen Mode (Settings -> Kitchen): how the kitchen gets its orders. Safe to run more than once.
--   tablet  : orders show on the Kitchen screen only, nothing is printed
--   printer : a KOT slip prints on the kitchen thermal printer
--   both    : the slip prints AND the order shows on the Kitchen screen

do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'restaurants' and column_name = 'kitchen_mode') then
    alter table public.restaurants add column kitchen_mode text not null default 'tablet';
    -- First run only: a restaurant whose printer is already fully set up (print key + IP) keeps printing
    update public.restaurants set kitchen_mode = 'both'
     where print_agent_key_hash <> '' and printer_ip <> '';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'restaurants_kitchen_mode_check') then
    alter table public.restaurants add constraint restaurants_kitchen_mode_check
      check (kitchen_mode in ('tablet', 'printer', 'both'));
  end if;
end $$;

notify pgrst, 'reload schema';

-- Check: shows each restaurant's kitchen mode
select name, kitchen_mode from public.restaurants;

-- ======================================================================
-- 20261124000019_remove_waiting_queue.sql
-- ======================================================================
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

-- ======================================================================
-- 20261124000020_dish_ready.sql
-- ======================================================================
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

-- ======================================================================
-- 20261202000021_edit_bill.sql
-- ======================================================================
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

-- ======================================================================
-- 20261203000022_menu_item_code.sql
-- ======================================================================
-- SRMS — Item code on each dish (optional), e.g. "035" Chicken Seekh Kabab, so captains can find a
-- dish by typing its code on the order screen and the parcel screen. Kept as text, exactly as
-- printed ("001", ".01", "0001" are different codes). Safe to run more than once.

alter table public.menu_items add column if not exists code text not null default '';
create index if not exists menu_items_restaurant_code_idx on public.menu_items (restaurant_id, code);

notify pgrst, 'reload schema';

-- Check: should show "code"
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'menu_items' and column_name = 'code';

-- ======================================================================
-- 20261203000023_shift_table.sql
-- ======================================================================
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

-- ======================================================================
-- 20261206000024_edit_bill_discount.sql
-- ======================================================================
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

-- ===== API role grants =====
-- Run once in Supabase → SQL Editor, after full-setup.sql.
-- Newer Supabase projects don't give the API roles access to tables created in SQL.
-- The app's server (secret key) needs full access; signed-in staff only read, and
-- Row Level Security policies in full-setup.sql decide which rows they see.

grant usage on schema public to service_role, authenticated;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant select on all tables in schema public to authenticated;

alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant select on tables to authenticated;

notify pgrst, 'reload schema';

-- ===== Dastarkhan / Upper / Lower sections =====
-- SRMS — Indian Tawafry sections: Dastarkhan / Upper / Lower, and a default section per captain.
-- Safe to run more than once.

alter table public.restaurant_tables drop constraint if exists restaurant_tables_section_check;
update public.restaurant_tables set section = 'dastarkhan' where section not in ('dastarkhan', 'upper', 'lower');
alter table public.restaurant_tables alter column section set default 'dastarkhan';
alter table public.restaurant_tables
  add constraint restaurant_tables_section_check check (section in ('dastarkhan', 'upper', 'lower'));

alter table public.staff add column if not exists default_section text;
alter table public.staff drop constraint if exists staff_default_section_check;
alter table public.staff
  add constraint staff_default_section_check
  check (default_section is null or default_section in ('dastarkhan', 'upper', 'lower'));

notify pgrst, 'reload schema';

select 'Indian Tawa Fry setup complete' as status;

-- ===== Per-dish Start Cooking =====
-- SRMS — per-dish "started cooking" for the kitchen display. Safe to run more than once.
-- A dish is New until the kitchen starts it (one dish, or the whole ticket), then Cooking,
-- then Ready (ready = true), then Served (served = true).

alter table public.order_items add column if not exists started    boolean not null default false;
alter table public.order_items add column if not exists started_at timestamptz;

-- Dishes the kitchen was already working on count as started
update public.order_items i
   set started = true, started_at = coalesce(i.ready_at, i.served_at, now())
  from public.orders o
 where o.id = i.order_id
   and not i.started
   and (i.ready or i.served or o.status not in ('pending', 'accepted'));

notify pgrst, 'reload schema';

-- ===== Offline billing =====
-- SRMS — offline billing on the manager PC. Safe to run more than once.
-- A bill made with no internet is saved on the PC with its own number (OFF-1, OFF-2...) and an id
-- made on the PC (client_id). When the internet is back it is uploaded once: client_id is unique,
-- so a retry can never create the same bill twice.

alter table public.bills add column if not exists client_id   text;
alter table public.bills add column if not exists offline_ref text;
create unique index if not exists bills_client_id_key on public.bills (client_id) where client_id is not null;

notify pgrst, 'reload schema';

-- SRMS — one bill paid partly by UPI and partly in cash. Safe to run more than once.
-- split_upi is the UPI part; the rest of the bill's total was cash. Empty = paid one way.

alter table public.bills add column if not exists split_upi numeric(12,2) check (split_upi > 0);

notify pgrst, 'reload schema';
