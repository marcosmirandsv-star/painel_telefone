-- Release candidate only. Do not apply without review.
create table public.reconcile_audit_sample_control (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false,
  expires_at timestamptz not null default '-infinity',
  reserved_requests integer not null default 0 check(reserved_requests between 0 and 360)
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
language plpgsql security invoker set search_path='' as $$
declare cutoff timestamptz;
begin
 perform pg_advisory_xact_lock(hashtext('reconcile-audit-sample-20261203'));
 update public.reconcile_audit_sample_runs set status='stopped',finished_at=clock_timestamp(),result=jsonb_build_object('reason','execution_expired') where status='running' and deadline_at<=clock_timestamp();
 if p_ticket is null or p_ticket not in ('1081635','1081995','1082091','1081984','1082682','1082779','1082761','1084696','1085121','1098594','1098604','1098639','1127570','1127770','1127907') then return null; end if;
 if exists(select 1 from public.reconcile_audit_sample_runs where ticket_id=p_ticket or status='running' or (status='stopped' and result->>'reason'='source_rate_limited')) then return null; end if;
 update public.reconcile_audit_sample_control set reserved_requests=reserved_requests+24
 where singleton and enabled and expires_at>clock_timestamp() and reserved_requests<=336
 returning least(expires_at,clock_timestamp()+interval '120 seconds') into cutoff;
 if cutoff is null then return null; end if;
 insert into public.reconcile_audit_sample_runs(ticket_id,status,deadline_at) values(p_ticket,'running',cutoff);
 return cutoff;
end $$;
revoke all on function public.admit_reconcile_audit_sample(text) from public,anon,authenticated;
grant execute on function public.admit_reconcile_audit_sample(text) to service_role;

-- One atomic settlement also persists a global stop after HTTP 429. An expired
-- process can be marked stopped on the next admission; its 24 reserved calls
-- remain spent and that ticket is never admitted a second time.
create function public.finish_reconcile_audit_sample(p_ticket text,p_status text,p_result jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare changed integer;
begin
 perform pg_advisory_xact_lock(hashtext('reconcile-audit-sample-20261203'));
 if p_status is null or p_status not in ('done','stopped') or p_result is null or jsonb_typeof(p_result)<>'object' then return false; end if;
 update public.reconcile_audit_sample_runs
 set status=case when deadline_at<=clock_timestamp() then 'stopped' else p_status end,
 result=case when deadline_at<=clock_timestamp() and p_result->>'reason' is distinct from 'source_rate_limited' then jsonb_build_object('reason','execution_expired') else p_result end,
 finished_at=clock_timestamp()
 where ticket_id=p_ticket and status='running';
 get diagnostics changed=row_count;
 if changed<>1 then return false; end if;
 if p_result->>'reason'='source_rate_limited' then
   update public.reconcile_audit_sample_control set enabled=false where singleton;
 end if;
 return exists(select 1 from public.reconcile_audit_sample_runs where ticket_id=p_ticket and status=p_status and result=p_result and deadline_at>clock_timestamp());
end $$;
revoke all on function public.finish_reconcile_audit_sample(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.finish_reconcile_audit_sample(text,text,jsonb) to service_role;
