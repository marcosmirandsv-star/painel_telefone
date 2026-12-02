-- Distinguish technical completion from agreement, without approving qualitative conclusions.
create or replace function public.vision360_auto_result_20261202(p_ticket text)
returns text language sql stable set search_path='' as $function$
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
 where s.ticket_id=p_ticket and q.status='done' and q.attempts=1 and q.lease_token is null and q.lease_until is null and q.error_code is null
 and exists(select 1 from vision360_batch_private.attempts t where t.ticket_id=q.ticket_id and t.attempt_no=1 and t.status='done')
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
revoke all on function public.vision360_auto_result_20261202(text) from public,anon,authenticated;
grant execute on function public.vision360_auto_result_20261202(text) to service_role;

-- Preserve both original stop records; certify the independently audited recovery.
create table public.vision360_auto_recovery_resolution_20261202 (
 ticket_id text primary key check(ticket_id='1096736'),
 evidence_audit_request_id bigint not null check(evidence_audit_request_id=68768),
 verified_references integer not null check(verified_references=13),
 result text not null check(result='inconclusive_review'),
 recorded_at timestamptz not null default now()
);
alter table public.vision360_auto_recovery_resolution_20261202 enable row level security;
revoke all on public.vision360_auto_recovery_resolution_20261202 from public,anon,authenticated;
grant select on public.vision360_auto_recovery_resolution_20261202 to service_role;
do $audit$
begin
 if public.vision360_auto_result_20261202('1096736')<>'inconclusive_review' or not exists(select 1 from public.vision360_same_second_recovery_20261202 where ticket_id='1096736' and status='stopped' and worker_http_status=200) or not exists(select 1 from public.vision360_auto_six_requests where ticket_id='1096736' and status='stopped') then raise exception 'Recovery outcome changed'; end if;
 if not exists(select 1 from net._http_response h where h.id=68768 and h.status_code=200 and h.content::jsonb->>'ticket_id'='1096736' and h.content::jsonb->'ready'='true'::jsonb and h.content::jsonb->'gaps'='[]'::jsonb and h.content::jsonb->'reference_count'='13'::jsonb and h.content::jsonb->'reference_matches'='13'::jsonb and h.content::jsonb->'transcript_hash_matches'='true'::jsonb and h.content::jsonb->'source_version_matches'='true'::jsonb and h.content::jsonb->'closure_matches'='true'::jsonb and h.content::jsonb->'exact_rating_matches'='true'::jsonb) then raise exception 'Independent audit missing'; end if;
 insert into public.vision360_auto_recovery_resolution_20261202(ticket_id,evidence_audit_request_id,verified_references,result) values('1096736',68768,13,'inconclusive_review');
end $audit$;

create or replace function public.vision360_auto_completed_20261202(p_ticket text)
returns boolean language sql stable set search_path='' as $function$
select public.vision360_auto_result_20261202(p_ticket) in ('convergent_review','inconclusive_review') and exists(
 select 1 from public.vision360_auto_six_requests r where r.ticket_id=p_ticket and (
 (r.status='done' and r.worker_http_status=200) or
 (r.ticket_id='1096736' and r.status='stopped' and exists(select 1 from public.vision360_auto_recovery_resolution_20261202 z where z.ticket_id=r.ticket_id))
 ));
$function$;
revoke all on function public.vision360_auto_completed_20261202(text) from public,anon,authenticated;
grant execute on function public.vision360_auto_completed_20261202(text) to service_role;

CREATE OR REPLACE FUNCTION public.admit_vision360_auto_six_20261202(p_ticket text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare ctl vision360_batch_private.control; successes integer; failures integer; used integer;
begin
 if p_ticket is null or p_ticket not in ('1095970','1096736','1097741','1098478','1098557','1098046') or clock_timestamp() >= '2026-12-10T00:00:00Z'::timestamptz then return false;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return false;end if;
 if exists(select 1 from public.vision360_auto_six_requests r where r.ticket_id=p_ticket or not public.vision360_auto_completed_20261202(r.ticket_id)) or exists(select 1 from vision360_batch_private.attempts where status='processing') then return false;end if;
 -- Strict order: all preceding slots must be technically complete, even if inconclusive.
 if exists(select 1 from unnest(array['1095970','1096736','1097741','1098478','1098557','1098046']) with ordinality s(ticket_id,slot) where s.slot<array_position(array['1095970','1096736','1097741','1098478','1098557','1098046'],p_ticket) and not public.vision360_auto_completed_20261202(s.ticket_id)) then return false;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return false;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
 if used>=ctl.daily_cap then return false;end if;
 if not exists(select 1 from public.clickdesk_360_work_queue w join vision360_batch_private.cohort c using(ticket_id) where w.ticket_id=p_ticket and w.status='pending' and w.attempts=0 and w.lease_token is null and w.next_attempt_at<=clock_timestamp() and w.analyst_id=c.analyst_id and w.team_id=c.team_id and w.occurred_date=c.occurred_date and w.satisfaction_label=c.satisfaction_label) or exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) then return false;end if;
 insert into public.vision360_auto_six_requests(ticket_id) values(p_ticket);
 return true;
end;
$function$
;
