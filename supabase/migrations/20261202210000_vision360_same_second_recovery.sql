-- One-time recovery for the pre-claim stop. Original audit remains stopped.
create table public.vision360_same_second_recovery_20261202 (
 ticket_id text primary key check(ticket_id='1096736'),
 requested_at timestamptz not null default now(),
 requested_by uuid,
 status text not null default 'running' check(status in ('running','done','stopped')),
 finished_at timestamptz,
 worker_http_status integer
);
alter table public.vision360_same_second_recovery_20261202 enable row level security;
revoke all on public.vision360_same_second_recovery_20261202 from public,anon,authenticated;
grant select,insert,update on public.vision360_same_second_recovery_20261202 to service_role;
create or replace function public.admit_vision360_same_second_recovery_20261202(p_requested_by uuid default null)
returns boolean language plpgsql set search_path='' as $function$
declare ctl vision360_batch_private.control; successes integer; failures integer; used integer;
begin
 if clock_timestamp()>='2026-12-03T00:00:00Z'::timestamptz then return false;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return false;end if;
 if exists(select 1 from public.vision360_same_second_recovery_20261202) or exists(select 1 from public.vision360_auto_six_requests where ticket_id not in ('1095970','1096736') or status='running') or not exists(select 1 from public.vision360_auto_six_requests where ticket_id='1095970' and status='done') or not exists(select 1 from public.vision360_auto_six_requests where ticket_id='1096736' and status='stopped' and worker_http_status=200) then return false;end if;
 if exists(select 1 from vision360_batch_private.attempts where status='processing' or ticket_id='1096736') or exists(select 1 from public.clickdesk_360_work_queue where status='processing') then return false;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return false;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
 if used>=ctl.daily_cap then return false;end if;
 if not exists(select 1 from public.clickdesk_360_work_queue w join vision360_batch_private.cohort c using(ticket_id) where w.ticket_id='1096736' and w.status='pending' and w.attempts=0 and w.lease_token is null and w.next_attempt_at<=clock_timestamp() and w.analyst_id=c.analyst_id and w.team_id=c.team_id and w.occurred_date=c.occurred_date and w.satisfaction_label=c.satisfaction_label and c.source_hash='a549ddb3855b611a93ae82d1c2c00fd0c08de0582b01dc03123acd764536b625') or exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id='1096736') then return false;end if;
 if p_requested_by is not null and not exists(select 1 from public.profiles where id=p_requested_by and lower(role::text)='master') then return false;end if;
 insert into public.vision360_same_second_recovery_20261202(ticket_id,requested_by) values('1096736',p_requested_by);
 return true;
end;
$function$;
revoke all on function public.admit_vision360_same_second_recovery_20261202(uuid) from public,anon,authenticated;
grant execute on function public.admit_vision360_same_second_recovery_20261202(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.claim_vision360_exact_batch_20261202(p_ticket text, p_rating_hash text, p_exact_rated_at timestamp with time zone, p_closed_at timestamp with time zone, p_last_message_id text, p_last_public_at timestamp with time zone, p_ledger_version text)
 RETURNS SETOF clickdesk_360_work_queue
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c vision360_batch_private.cohort; ctl vision360_batch_private.control; w public.clickdesk_360_work_queue; successes integer; failures integer; used integer; token uuid; today date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 -- Only the six remaining tickets of the original pilot, individually verified from ClickDesk.
 if p_ticket is null or p_ticket not in ('1095970','1096736','1097741','1098478','1098557','1098046') then return;end if;
 if p_rating_hash is null or p_exact_rated_at is null or p_closed_at is null or p_last_message_id is null or p_last_public_at is null or p_ledger_version is null then return;end if;
 if p_ticket='1095970' and (p_exact_rated_at<>'2026-11-16T19:00:30.000Z'::timestamptz or p_closed_at<>'2026-11-16T19:00:24.000Z'::timestamptz) then return;end if;
 if p_ticket='1096736' and (p_exact_rated_at<>'2026-11-16T19:20:59.000Z'::timestamptz or p_closed_at<>'2026-11-16T19:20:31.000Z'::timestamptz) then return;end if;
 if p_ticket='1097741' and (p_exact_rated_at<>'2026-11-17T16:33:43.000Z'::timestamptz or p_closed_at<>'2026-11-17T16:33:28.000Z'::timestamptz) then return;end if;
 if p_ticket='1098478' and (p_exact_rated_at<>'2026-11-18T12:25:08.000Z'::timestamptz or p_closed_at<>'2026-11-18T12:25:03.000Z'::timestamptz) then return;end if;
 if p_ticket='1098557' and (p_exact_rated_at<>'2026-11-18T13:15:53.000Z'::timestamptz or p_closed_at<>'2026-11-18T13:15:49.000Z'::timestamptz) then return;end if;
 if p_ticket='1098046' and (p_exact_rated_at<>'2026-11-18T21:01:56.000Z'::timestamptz or p_closed_at<>'2026-11-18T21:01:30.000Z'::timestamptz) then return;end if;
 if p_last_public_at>p_closed_at or p_closed_at>=p_exact_rated_at then return;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return; end if;
 if not exists(select 1 from public.vision360_auto_six_requests where ticket_id=p_ticket and status='running') and not (p_ticket='1096736' and exists(select 1 from public.vision360_auto_six_requests where ticket_id=p_ticket and status='stopped') and exists(select 1 from public.vision360_same_second_recovery_20261202 where ticket_id=p_ticket and status='running')) then return;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or c.source_hash is distinct from p_rating_hash then return;end if;
 -- Existing expired leases are not modified by this pilot; active claims block it.
 if exists(select 1 from public.clickdesk_360_work_queue q join vision360_batch_private.cohort m using(ticket_id) where q.status='processing') or exists(select 1 from vision360_batch_private.attempts where status='processing') then return;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=today;
 if used>=ctl.daily_cap then return;end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.analyst_id<>c.analyst_id or w.team_id<>c.team_id or w.occurred_date<>c.occurred_date or w.satisfaction_label<>c.satisfaction_label or w.attempts>=3 or w.lease_token is not null or w.next_attempt_at>clock_timestamp() or w.status<>'pending' or w.attempts<>0 or (w.error_code is not null and w.error_code not in ('provider_timeout','provider_http_429','provider_http_500','provider_http_502','provider_http_503','provider_http_504','worker_lease_expired') and not (p_ticket='1098236' and w.status='failed' and w.attempts=1 and w.error_code='evidence_gap' and exists(select 1 from vision360_batch_private.dispositions d where d.lease_token in(select a.lease_token from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no=1) and d.classification='terminal_inconclusive_no_ai'))) then return;end if;
 if exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket) or not exists(select 1 from public.chat_analysts where id=c.analyst_id and team_id=c.team_id and active) or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id and r.rated_at=c.rated_at) or not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket and l.analyst_id=c.analyst_id and l.team_id=c.team_id and l.occurred_date=c.occurred_date and l.satisfaction_label=c.satisfaction_label and l.last_public_message_id=c.last_message_id and l.rating_timestamp_warning=false and l.last_public_message_id=p_last_message_id and l.last_public_at=p_last_public_at and l.evidence_version=p_ledger_version and date_trunc('minute',p_exact_rated_at)=date_trunc('minute',c.rated_at) and l.last_public_at<=p_closed_at and p_closed_at<p_exact_rated_at) then return;end if;
 token:=gen_random_uuid();
 insert into vision360_batch_private.attempts(lease_token,ticket_id,attempt_no,started_day,status) values(token,p_ticket,w.attempts+1,today,'processing');
 return query update public.clickdesk_360_work_queue q set status='processing',attempts=q.attempts+1,lease_token=token,lease_until=clock_timestamp()+interval '5 minutes',error_code=null,updated_at=clock_timestamp() where q.ticket_id=p_ticket and q.status=w.status and q.attempts=w.attempts and q.lease_token is null returning q.*;
end $function$

;
