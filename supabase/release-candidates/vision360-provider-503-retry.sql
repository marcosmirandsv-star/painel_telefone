-- One explicit Master retry for the already-authorized pilot ticket 1097741.
-- Preserve original admission/attempt, exact time proof, daily cap, failure ratio,
-- sequence and insert-only persistence. No automatic retry or provider changes.
begin;
alter table public.vision360_auto_six_requests
 add column retry_status text,
 add column retry_requested_at timestamptz,
 add column retry_requested_by uuid,
 add column retry_finished_at timestamptz,
 add column retry_http_status integer,
 add constraint vision360_provider_503_retry_state check (
   (retry_status is null and retry_requested_at is null and retry_requested_by is null and retry_finished_at is null and retry_http_status is null)
   or (ticket_id='1097741' and status='stopped' and retry_status is not null and retry_status in ('running','done','stopped')
    and retry_requested_at is not null and retry_requested_by is not null
    and ((retry_status='running' and retry_finished_at is null and retry_http_status is null) or (retry_status in ('done','stopped') and retry_finished_at is not null))
    and (retry_http_status is null or retry_http_status between 100 and 599)
    and (retry_status<>'done' or (retry_http_status is not null and retry_http_status=200)))
 );
create function public.admit_vision360_provider_503_retry(p_ticket text,p_requested_by uuid)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare ctl vision360_batch_private.control; successes integer; failures integer; used integer;
begin
 if p_ticket is distinct from '1097741' or p_requested_by is null or clock_timestamp()>='2026-12-10T00:00:00Z'::timestamptz then return false; end if;
 if not exists(select 1 from public.profiles p where p.id=p_requested_by and p.role::text='master') then return false;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return false;end if;
 if not public.vision360_auto_completed_20261202('1095970') or not public.vision360_auto_completed_20261202('1096736') then return false;end if;
 if exists(select 1 from public.vision360_auto_six_requests r where r.ticket_id<>p_ticket and not public.vision360_auto_completed_20261202(r.ticket_id)) or exists(select 1 from vision360_batch_private.attempts where status='processing') or exists(select 1 from public.clickdesk_360_work_queue where status='processing') then return false;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return false;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
 if used>=ctl.daily_cap then return false;end if;
 if not exists(select 1 from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no=1 and a.status='failed' and a.error_code='provider_http_503') or exists(select 1 from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no>=2) then return false;end if;
 if not exists(select 1 from public.clickdesk_360_work_queue w join vision360_batch_private.cohort c using(ticket_id) where w.ticket_id=p_ticket and w.status='failed' and w.attempts=1 and w.error_code='provider_http_503' and w.lease_token is null and w.lease_until is null and w.next_attempt_at<=clock_timestamp() and w.analyst_id=c.analyst_id and w.team_id=c.team_id and w.occurred_date=c.occurred_date and w.satisfaction_label=c.satisfaction_label) or exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket) then return false;end if;
 update public.vision360_auto_six_requests set retry_status='running',retry_requested_at=clock_timestamp(),retry_requested_by=p_requested_by
 where ticket_id=p_ticket and status='stopped' and retry_status is null and finished_at is not null;
 return found;
end;
$fn$;
revoke all on function public.admit_vision360_provider_503_retry(text,uuid) from public,anon,authenticated;
grant execute on function public.admit_vision360_provider_503_retry(text,uuid) to service_role;

CREATE OR REPLACE FUNCTION public.claim_vision360_exact_batch_20261202(p_ticket text, p_rating_hash text, p_exact_rated_at timestamp with time zone, p_closed_at timestamp with time zone, p_last_message_id text, p_last_public_at timestamp with time zone, p_ledger_version text)
 RETURNS SETOF clickdesk_360_work_queue
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c vision360_batch_private.cohort; ctl vision360_batch_private.control; w public.clickdesk_360_work_queue; successes integer; failures integer; used integer; token uuid; today date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date; retry_503 boolean := false;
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
 retry_503 := p_ticket='1097741' and exists(select 1 from public.vision360_auto_six_requests r where r.ticket_id=p_ticket and r.status='stopped' and r.retry_status='running' and r.retry_requested_at is not null) and exists(select 1 from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no=1 and a.status='failed' and a.error_code='provider_http_503') and not exists(select 1 from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no>=2);
 if not retry_503 and not exists(select 1 from public.vision360_auto_six_requests where ticket_id=p_ticket and status='running') and not (p_ticket='1096736' and exists(select 1 from public.vision360_auto_six_requests where ticket_id=p_ticket and status='stopped') and exists(select 1 from public.vision360_same_second_recovery_20261202 where ticket_id=p_ticket and status='running')) then return;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or c.source_hash is distinct from p_rating_hash then return;end if;
 -- Existing expired leases are not modified by this pilot; active claims block it.
 if exists(select 1 from public.clickdesk_360_work_queue q join vision360_batch_private.cohort m using(ticket_id) where q.status='processing') or exists(select 1 from vision360_batch_private.attempts where status='processing') then return;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=today;
 if used>=ctl.daily_cap then return;end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.analyst_id<>c.analyst_id or w.team_id<>c.team_id or w.occurred_date<>c.occurred_date or w.satisfaction_label<>c.satisfaction_label or w.attempts>=3 or w.lease_token is not null or w.next_attempt_at>clock_timestamp() or (not retry_503 and (w.status<>'pending' or w.attempts<>0)) or (retry_503 and (w.status<>'failed' or w.attempts<>1 or w.error_code is distinct from 'provider_http_503')) or (w.error_code is not null and w.error_code not in ('provider_timeout','provider_http_429','provider_http_500','provider_http_502','provider_http_503','provider_http_504','worker_lease_expired') and not (p_ticket='1098236' and w.status='failed' and w.attempts=1 and w.error_code='evidence_gap' and exists(select 1 from vision360_batch_private.dispositions d where d.lease_token in(select a.lease_token from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no=1) and d.classification='terminal_inconclusive_no_ai'))) then return;end if;
 if exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket) or not exists(select 1 from public.chat_analysts where id=c.analyst_id and team_id=c.team_id and active) or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id and r.rated_at=c.rated_at) or not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket and l.analyst_id=c.analyst_id and l.team_id=c.team_id and l.occurred_date=c.occurred_date and l.satisfaction_label=c.satisfaction_label and l.last_public_message_id=c.last_message_id and l.rating_timestamp_warning=false and l.last_public_message_id=p_last_message_id and l.last_public_at=p_last_public_at and l.evidence_version=p_ledger_version and date_trunc('minute',p_exact_rated_at)=date_trunc('minute',c.rated_at) and l.last_public_at<=p_closed_at and p_closed_at<p_exact_rated_at) then return;end if;
 token:=gen_random_uuid();
 insert into vision360_batch_private.attempts(lease_token,ticket_id,attempt_no,started_day,status) values(token,p_ticket,w.attempts+1,today,'processing');
 return query update public.clickdesk_360_work_queue q set status='processing',attempts=q.attempts+1,lease_token=token,lease_until=clock_timestamp()+interval '5 minutes',error_code=null,updated_at=clock_timestamp() where q.ticket_id=p_ticket and q.status=w.status and q.attempts=w.attempts and q.lease_token is null returning q.*;
end $function$;

CREATE OR REPLACE FUNCTION public.vision360_auto_result_20261202(p_ticket text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select coalesce((
 select case when a.analysis->'_readings_agreed'='true'::jsonb then 'convergent_review'
 when a.analysis->'_readings_agreed'='false'::jsonb
 and a.analysis->'human_influence'->>'classification'='unclear'
 and a.analysis->'human_influence'->>'confidence'='low'
 and a.analysis->'analyst_takeaway'->>'kind'='none'
 and a.analysis->'analyst_takeaway'->>'confidence'='low'
 then 'inconclusive_review' else 'technical_stop' end
 from (values ('1095970','a60db62b032218599df05501b0837baef60adef3ec9a1465331bf77568875f38','2026-11-16T19:00:30.000Z','2026-11-16T19:00:24.000Z'),
('1096736','a549ddb3855b611a93ae82d1c2c00fd0c08de0582b01dc03123acd764536b625','2026-11-16T19:20:59.000Z','2026-11-16T19:20:31.000Z'),
('1097741','ce69a8075d77b58b3f0fe67b8375d4bc9dff27b7b3084b62179d01340cf8e0a8','2026-11-17T16:33:43.000Z','2026-11-17T16:33:28.000Z'),
('1098478','79602fdb8e47efa27a8d26b32fc305e2df5fea12e8fe9c1310abdc4c1870f924','2026-11-18T12:25:08.000Z','2026-11-18T12:25:03.000Z'),
('1098557','5334df14eef8f55b2e1fe8af34e1da753ecc7118e8b7d5293d355981e1b2e67e','2026-11-18T13:15:53.000Z','2026-11-18T13:15:49.000Z'),
('1098046','64328f1881d3e0cc8c3b218f0ef62ff662e7dd5b989139909346f0f4a2c77969','2026-11-18T21:01:56.000Z','2026-11-18T21:01:30.000Z')) s(ticket_id,rating_hash,rated_at,closed_at)
 join public.clickdesk_360_work_queue q on q.ticket_id=s.ticket_id
 join public.clickdesk_qualitative_analyses a on a.clickdesk_ticket_id=q.ticket_id and a.analyst_id=q.analyst_id and a.occurred_date=q.occurred_date and a.satisfaction_label=q.satisfaction_label
 join public.clickdesk_final_ticket_ledger l on l.ticket_id=q.ticket_id and l.analyst_id=q.analyst_id and l.team_id=q.team_id and l.occurred_date=q.occurred_date and l.satisfaction_label=q.satisfaction_label
 join public.clickdesk_event_ratings r on r.ticket_id=q.ticket_id and r.analyst_id=q.analyst_id and r.source_hash=s.rating_hash
 where s.ticket_id=p_ticket and q.status='done' and q.attempts=case when p_ticket='1097741' and exists(select 1 from public.vision360_auto_six_requests a where a.ticket_id=p_ticket and a.retry_status in ('running','done')) then 2 else 1 end and q.lease_token is null and q.lease_until is null and q.error_code is null
 and exists(select 1 from vision360_batch_private.attempts t where t.ticket_id=q.ticket_id and t.attempt_no=q.attempts and t.status='done')
 and not exists(select 1 from public.clickdesk_final_ticket_pending z where z.ticket_id=q.ticket_id)
 and l.rating_timestamp_warning=false
 and l.last_public_at<=s.closed_at::timestamptz
 and date_trunc('minute',s.rated_at::timestamptz)=date_trunc('minute',r.rated_at)
 and a.validation_status in ('pending','approved')
 and a.transcript_hash ~ '^[a-f0-9]{64}$' and a.transcript_characters>=40
 and a.analysis->>'_analysis_version'='3' and a.analysis->'exclusion_eligible'='false'::jsonb
 and a.analysis->'_two_independent_readings'='true'::jsonb
 and a.analysis->'primary_cause'->>'category'='unclear' and a.analysis->'primary_cause'->>'confidence'='low'
 and a.analysis->'coaching_signal'->'available'='false'::jsonb
 and a.analysis->'_source_coverage'->>'mode'='snapshot_verified'
 and a.analysis->'_source_coverage'->'text_only'='true'::jsonb
 and a.analysis->'_source_coverage'->'partial'='true'::jsonb
 and a.analysis->'_source_coverage'->>'rating_hash'=s.rating_hash
 and a.analysis->'_source_coverage'->>'exact_rating_at'=s.rated_at
 and a.analysis->'_source_coverage'->>'exact_closed_at'=s.closed_at
 and case when jsonb_typeof(a.analysis->'evidence_refs')='array' then jsonb_array_length(a.analysis->'evidence_refs') between 1 and 6 else false end
 and case when jsonb_typeof(a.analysis->'_independent_readings')='array' then jsonb_array_length(a.analysis->'_independent_readings')=2 else false end
),'technical_stop');
$function$;

CREATE OR REPLACE FUNCTION public.vision360_auto_completed_20261202(p_ticket text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select public.vision360_auto_result_20261202(p_ticket) in ('convergent_review','inconclusive_review') and exists(
 select 1 from public.vision360_auto_six_requests r where r.ticket_id=p_ticket and (
 (r.status='done' and r.worker_http_status=200) or
 (r.ticket_id='1097741' and r.status='stopped' and r.retry_status='done' and r.retry_http_status=200) or
 (r.ticket_id='1096736' and r.status='stopped' and exists(select 1 from public.vision360_auto_recovery_resolution_20261202 z where z.ticket_id=r.ticket_id))
 ));
$function$;

commit;
