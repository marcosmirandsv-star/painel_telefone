-- One authenticated scheduled invocation for each named second attempt; no queue reset.
create table public.vision360_six_dispatch_20261203(
 ticket_id text primary key check(ticket_id in ('1082449','1082894','1082926','1086522','1093401','1094762')),
 status text not null default 'running' check(status in ('running','done','stopped')),
 requested_at timestamptz not null default clock_timestamp(),
 finished_at timestamptz,
 worker_http_status integer check(worker_http_status between 100 and 599),
 check((status='running' and finished_at is null) or (status<>'running' and finished_at is not null))
);
create unique index vision360_six_dispatch_one_running_20261203 on public.vision360_six_dispatch_20261203 ((1)) where status='running';
alter table public.vision360_six_dispatch_20261203 enable row level security;
revoke all on public.vision360_six_dispatch_20261203 from public,anon,authenticated;
grant select,insert,update on public.vision360_six_dispatch_20261203 to service_role;

create function public.admit_vision360_six_dispatch_20261203(p_ticket text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare ctl vision360_batch_private.control; c vision360_batch_private.cohort;
 successes integer; failures integer; used integer;
 ids text[]:=array['1082449','1082894','1082926','1086522','1093401','1094762'];
begin
 if p_ticket is null or p_ticket<>all(ids) or clock_timestamp()>='2026-12-04T00:00:00Z'::timestamptz then return false;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled or ctl.daily_cap>20 then return false;end if;
 if exists(select 1 from public.vision360_six_dispatch_20261203 where ticket_id=p_ticket or status='running' or status='stopped')
 or exists(select 1 from public.clickdesk_360_work_queue where status='processing')
 or exists(select 1 from vision360_batch_private.attempts where status='processing') then return false;end if;
 if exists(select 1 from unnest(ids) with ordinality s(ticket_id,slot)
 where s.slot<array_position(ids,p_ticket)
 and not exists(select 1 from public.vision360_six_dispatch_20261203 d where d.ticket_id=s.ticket_id and d.status='done')) then return false;end if;
 select count(*) filter(where a.status='done'),count(*) filter(where a.status='failed') into successes,failures
 from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return false;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
 if used>=ctl.daily_cap then return false;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or not exists(select 1 from public.clickdesk_360_work_queue w where w.ticket_id=p_ticket
 and w.attempts=1 and w.lease_token is null and w.next_attempt_at<=clock_timestamp()
 and w.analyst_id=c.analyst_id and w.team_id=c.team_id and w.occurred_date=c.occurred_date and w.satisfaction_label=c.satisfaction_label
 and ((p_ticket in ('1082449','1082894','1082926') and w.status='pending' and w.error_code='gemini_http_401')
 or (p_ticket in ('1086522','1093401','1094762') and w.status='failed' and w.error_code='partial_coverage_fault_language')))
 or exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) then return false;end if;
 insert into public.vision360_six_dispatch_20261203(ticket_id) values(p_ticket);
 return true;
end $fn$;
revoke all on function public.admit_vision360_six_dispatch_20261203(text) from public,anon,authenticated;
grant execute on function public.admit_vision360_six_dispatch_20261203(text) to service_role;
