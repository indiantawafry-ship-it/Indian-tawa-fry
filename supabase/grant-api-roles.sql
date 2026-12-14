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
