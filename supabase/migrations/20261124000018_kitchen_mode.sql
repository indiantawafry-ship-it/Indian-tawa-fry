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
