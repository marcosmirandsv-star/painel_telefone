-- Correct the terminal gate, not the model or its output.
-- Existing successful retry 1097741 was stopped solely by the legacy coaching=false gate.
-- Original status, HTTP result, timestamps and both attempt records remain unchanged.
begin;
select pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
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
 where s.ticket_id=p_ticket and q.status='done' and q.attempts=case when p_ticket='1097741' and exists(select 1 from public.vision360_auto_six_requests a where a.ticket_id=p_ticket and a.retry_status in ('running','done','stopped') and a.retry_requested_at is not null) then 2 else 1 end and q.lease_token is null and q.lease_until is null and q.error_code is null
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
 -- Preserve the original no-coaching path; accept grounded, convergent coaching without inferring the rating cause.
 and (
  a.analysis->'coaching_signal'->'available'='false'::jsonb
  or (
   a.analysis->'coaching_signal'->'available'='true'::jsonb
   and a.analysis->'_readings_agreed'='true'::jsonb
   and a.analysis->'analyst_takeaway'->>'kind' in ('maintain','develop')
   and a.analysis->'human_influence'->>'classification'='unclear'
   and a.analysis->'human_influence'->>'confidence'='low'
   and a.analysis->'controllability'->>'classification'='unclear'
   and a.analysis->'_evidence_redacted'='true'::jsonb
   and a.analysis->'dimension_confidence'->>'rating_cause'='low'
   and a.analysis->'dimension_confidence'->>'human_influence'='low'
   and case when jsonb_typeof(a.analysis->'development_evidence')='array'
    then jsonb_array_length(a.analysis->'development_evidence') between 1 and 6 else false end
   and (a.analysis->'development_evidence') <@ (a.analysis->'evidence_refs')
   and a.analysis->'development_evidence'=a.analysis->'_independent_readings'->0->'development_evidence'
   and a.analysis->'development_evidence'=a.analysis->'_independent_readings'->1->'development_evidence'
   and a.analysis->'analyst_takeaway'->>'kind'=a.analysis->'_independent_readings'->0->'analyst_takeaway'->>'kind'
   and a.analysis->'analyst_takeaway'->>'kind'=a.analysis->'_independent_readings'->1->'analyst_takeaway'->>'kind'
   and a.analysis->'_independent_readings'->0->'coaching_signal'->'available'='true'::jsonb
   and a.analysis->'_independent_readings'->1->'coaching_signal'->'available'='true'::jsonb
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(a.analysis->'development_evidence')='array' then a.analysis->'development_evidence' else '[]'::jsonb end) e
    where e->>'scope' is distinct from 'analyst_behavior' or coalesce(e->>'message_id','')='' or coalesce(e->>'quote','')='')
  )
 )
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
do $verify$
begin
 if not public.vision360_auto_completed_20261202('1095970') or not public.vision360_auto_completed_20261202('1096736') then raise exception 'previous completion changed'; end if;
 if public.vision360_auto_result_20261202('1097741')<>'convergent_review' then raise exception 'stored retry does not meet corrected evidence gate';end if;
 if not exists(select 1 from vision360_batch_private.attempts where ticket_id='1097741' and attempt_no=1 and status='failed' and error_code='provider_http_503') then raise exception 'original attempt missing';end if;
 update public.vision360_auto_six_requests set retry_status='done'
 where ticket_id='1097741' and status='stopped' and retry_status='stopped' and retry_http_status=200 and retry_finished_at is not null;
 if not found then raise exception 'expected stopped retry audit not found'; end if;
 if not public.vision360_auto_completed_20261202('1097741') then raise exception 'retry completion not confirmed';end if;
end;
$verify$;
commit;
