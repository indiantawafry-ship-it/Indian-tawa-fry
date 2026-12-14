-- SRMS — Item code on each dish (optional), e.g. "035" Chicken Seekh Kabab, so captains can find a
-- dish by typing its code on the order screen and the parcel screen. Kept as text, exactly as
-- printed ("001", ".01", "0001" are different codes). Safe to run more than once.

alter table public.menu_items add column if not exists code text not null default '';
create index if not exists menu_items_restaurant_code_idx on public.menu_items (restaurant_id, code);

notify pgrst, 'reload schema';

-- Check: should show "code"
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'menu_items' and column_name = 'code';
