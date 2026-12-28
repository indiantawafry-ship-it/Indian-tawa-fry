-- SRMS — one bill paid partly by UPI and partly in cash. Safe to run more than once.
-- split_upi is the UPI part; the rest of the bill's total was cash. Empty = paid one way.

alter table public.bills add column if not exists split_upi numeric(12,2) check (split_upi > 0);

notify pgrst, 'reload schema';
