-- Restore missing singleton without touching an existing lease.
insert into public.clickdesk_reconciliation_cycle(singleton,lease_token,lease_until) values(true,null,null) on conflict(singleton) do nothing;
