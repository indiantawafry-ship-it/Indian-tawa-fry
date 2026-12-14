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
