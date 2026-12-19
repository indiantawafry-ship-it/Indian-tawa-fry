-- SRMS — offline billing on the manager PC. Safe to run more than once.
-- A bill made with no internet is saved on the PC with its own number (OFF-1, OFF-2...) and an id
-- made on the PC (client_id). When the internet is back it is uploaded once: client_id is unique,
-- so a retry can never create the same bill twice.

alter table public.bills add column if not exists client_id   text;
alter table public.bills add column if not exists offline_ref text;
create unique index if not exists bills_client_id_key on public.bills (client_id) where client_id is not null;

notify pgrst, 'reload schema';
