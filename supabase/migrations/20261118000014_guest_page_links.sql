-- SRMS — Links on the guest page the table QR opens (/welcome). Safe to run more than once.
-- Edited by the admin in Settings → Guest Page (Table QR).

alter table public.restaurants add column if not exists wifi_name         text not null default '';
alter table public.restaurants add column if not exists wifi_password     text not null default '';
alter table public.restaurants add column if not exists instagram_url     text not null default '';
alter table public.restaurants add column if not exists whatsapp_number   text not null default '';
alter table public.restaurants add column if not exists google_review_url text not null default '';

notify pgrst, 'reload schema';
