-- Release candidate only. Do not apply without review.
create table public.reconcile_audit_sample_control (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  expires_at timestamptz not null default '-infinity'
);
insert into public.reconcile_audit_sample_control(singleton) values(true);
create table public.reconcile_audit_sample_runs (
  ticket_id text primary key check(ticket_id in ('1081635','1081995','1082091','1081984','1082682','1082779','1082761','1084696','1085121','1098594','1098604','1098639','1127570','1127770','1127907')),
  status text not null check(status in ('running','done','stopped')),
  started_at timestamptz not null default now(),
  deadline_at timestamptz not null,
  finished_at timestamptz,
  result jsonb
);
create unique index reconcile_audit_one_running on public.reconcile_audit_sample_runs ((true)) where status='running';
alter table public.reconcile_audit_sample_control enable row level security;
alter table public.reconcile_audit_sample_runs enable row level security;
revoke all on public.reconcile_audit_sample_control,public.reconcile_audit_sample_runs from public,anon,authenticated;
grant select,insert,update on public.reconcile_audit_sample_control,public.reconcile_audit_sample_runs to service_role;
create function public.admit_reconcile_audit_sample(p_ticket text) returns timestamptz
language plpgsql security invoker set search_path='' as $
declare cutoff timestamptz;
begin
 perform pg_advisory_xact_lock(hashtext('reconcile-audit-sample-20261203'));
 update public.reconcile_audit_sample_runs set status='stopped',finished_at=clock_timestamp(),result=jsonb_build_object('reason','execution_expired') where status='running' and deadline_at<=clock_timestamp();
 select least(expires_at,clock_timestamp()+interval '120 seconds') into cutoff from public.reconcile_audit_sample_control where singleton and enabled and expires_at>clock_timestamp();
 if cutoff is null then return null; end if;
 if p_ticket is null or p_ticket not in ('1081635','1081995','1082091','1081984','1082682','1082779','1082761','1084696','1085121','1098594','1098604','1098639','1127570','1127770','1127907') then return null; end if;
 if exists(select 1 from public.reconcile_audit_sample_runs where ticket_id=p_ticket or status in ('running','stopped')) then return null; end if;
 insert into public.reconcile_audit_sample_runs(ticket_id,status,deadline_at) values(p_ticket,'running',cutoff);
 return cutoff;
end $$;
revoke all on function public.admit_reconcile_audit_sample(text) from public,anon,authenticated;
grant execute on function public.admit_reconcile_audit_sample(text) to service_role;
