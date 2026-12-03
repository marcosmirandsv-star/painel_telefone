-- Six named second attempts only. The existing twenty-ticket cohort and automatic claims stay unchanged.
begin;
insert into vision360_batch_private.cohort(ticket_id,source_hash,analyst_id,team_id,occurred_date,satisfaction_label,rated_at,last_message_id)
values
('1082449','547c4124df4c459a2a72abf177a52dff499d823cb9ace71ea3a3b680220eeb35','97f0071d-ae22-4d90-8c4d-1545e00b4a7d','6a9ad22d-7c6f-48e0-98bc-60561dcc8008','2026-11-03','negative','2026-11-03 12:48:00+00','3822304'),
('1082894','2d831a5cda2365dae321dcbab4c1c8b7ca820e4cdc332964d4e78c2f1d7785b5','0a11d1c7-1590-4690-875c-b1e7ae49af8f','dc039139-7bec-4271-a27a-38a32959a892','2026-11-03','negative','2026-11-03 15:13:00+00','3833377'),
('1082926','bdcd0a5cd971ae4f9f10710b529b3b550c3bc81e8fd8bf75185f8ec566e03d78','598d5aec-15c8-4504-85f7-4521c1a040fc','6a9ad22d-7c6f-48e0-98bc-60561dcc8008','2026-11-03','negative','2026-11-03 19:56:00+00','3850940');

create function public.claim_vision360_reprocess_six_20261203(p_ticket text,p_rating_hash text)
returns setof public.clickdesk_360_work_queue language plpgsql security invoker set search_path='' as $fn$
declare c vision360_batch_private.cohort; ctl vision360_batch_private.control; w public.clickdesk_360_work_queue;
 successes integer; failures integer; used integer; token uuid; today date:=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 if p_ticket is null or p_ticket not in ('1082449','1082894','1082926','1086522','1093401','1094762') then return;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled or ctl.daily_cap>20 then return;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or c.source_hash is distinct from p_rating_hash then return;end if;
 if exists(select 1 from public.clickdesk_360_work_queue where status='processing')
 or exists(select 1 from vision360_batch_private.attempts where status='processing') then return;end if;
 select count(*) filter(where a.status='done'),count(*) filter(where a.status='failed') into successes,failures
 from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=today;
 if used>=ctl.daily_cap then return;end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.attempts<>1 or w.lease_token is not null or w.next_attempt_at>clock_timestamp()
 or w.analyst_id is distinct from c.analyst_id or w.team_id is distinct from c.team_id
 or w.occurred_date is distinct from c.occurred_date or w.satisfaction_label is distinct from c.satisfaction_label
 or not ((p_ticket in ('1082449','1082894','1082926') and w.status='pending' and w.error_code='gemini_http_401')
 or (p_ticket in ('1086522','1093401','1094762') and w.status='failed' and w.error_code='partial_coverage_fault_language')) then return;end if;
 if exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket)
 or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket)
 or not exists(select 1 from public.chat_analysts where id=c.analyst_id and team_id=c.team_id and active)
 or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id and r.rated_at=c.rated_at)
 or not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket and l.analyst_id=c.analyst_id and l.team_id=c.team_id and l.occurred_date=c.occurred_date and l.satisfaction_label=c.satisfaction_label and l.last_public_message_id=c.last_message_id and l.rating_timestamp_warning=false and l.last_public_at<date_trunc('minute',c.rated_at)) then return;end if;
 token:=gen_random_uuid();
 insert into vision360_batch_private.attempts(lease_token,ticket_id,attempt_no,started_day,status) values(token,p_ticket,2,today,'processing');
 return query update public.clickdesk_360_work_queue q set status='processing',attempts=2,lease_token=token,lease_until=clock_timestamp()+interval '5 minutes',error_code=null,updated_at=clock_timestamp()
 where q.ticket_id=p_ticket and q.status=w.status and q.attempts=1 and q.lease_token is null returning q.*;
end $fn$;
revoke all on function public.claim_vision360_reprocess_six_20261203(text,text) from public,anon,authenticated;
grant execute on function public.claim_vision360_reprocess_six_20261203(text,text) to service_role;

create function public.finish_vision360_reprocess_six_20261203(p_ticket text,p_lease uuid,p_analysis jsonb,p_model text,p_hash text,p_characters integer,p_rating_hash text)
returns boolean language plpgsql security invoker set search_path='' as $fn$
declare w public.clickdesk_360_work_queue; c vision360_batch_private.cohort; l public.clickdesk_final_ticket_ledger; n integer;
begin
 if p_ticket is null or p_ticket not in ('1082449','1082894','1082926','1086522','1093401','1094762') then return false;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or c.source_hash is distinct from p_rating_hash then return false;end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.status<>'processing' or w.attempts<>2 or w.lease_token is distinct from p_lease
 or w.lease_until is null or w.lease_until<=clock_timestamp() or w.analyst_id is distinct from c.analyst_id or w.team_id is distinct from c.team_id then return false;end if;
 if not exists(select 1 from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no=2 and a.lease_token=p_lease and a.status='processing') then return false;end if;
 select * into l from public.clickdesk_final_ticket_ledger where ticket_id=p_ticket for share;
 if not found or l.analyst_id is distinct from c.analyst_id or l.team_id is distinct from c.team_id or l.occurred_date is distinct from c.occurred_date
 or l.satisfaction_label is distinct from c.satisfaction_label or l.last_public_message_id is distinct from c.last_message_id or l.rating_timestamp_warning is distinct from false
 or l.last_public_at>=date_trunc('minute',c.rated_at) or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket)
 or not exists(select 1 from public.chat_analysts where id=c.analyst_id and team_id=c.team_id and active)
 or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id and r.rated_at=c.rated_at) then return false;end if;
 if p_characters<40 or p_hash !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_analysis)<>'object'
 or p_analysis->'exclusion_eligible' is distinct from 'false'::jsonb or p_analysis->>'_analysis_version' is distinct from '3'
 or p_analysis->>'_evidence_redacted' is distinct from 'true' or p_analysis->'primary_cause'->>'category' is distinct from 'unclear'
 or p_analysis->'primary_cause'->>'confidence' is distinct from 'low' or p_analysis->'human_influence'->>'classification' is distinct from 'unclear'
 or p_analysis->'dimension_confidence'->>'rating_cause' is distinct from 'low'
 or p_analysis->'_two_independent_readings' is distinct from 'true'::jsonb
 or jsonb_typeof(p_analysis->'evidence_refs') is distinct from 'array'
 or jsonb_array_length(p_analysis->'evidence_refs') not between 1 and 6 then return false;end if;
 insert into public.clickdesk_qualitative_analyses(clickdesk_ticket_id,analyst_id,occurred_date,area,satisfaction_label,analysis,model,transcript_hash,transcript_characters,created_by,validation_status,updated_at)
 values(p_ticket,l.analyst_id,l.occurred_date,l.area,l.satisfaction_label,p_analysis,p_model,p_hash,p_characters,null,'pending',clock_timestamp())
 on conflict(clickdesk_ticket_id) do nothing;
 get diagnostics n=row_count;
 if n<>1 then return false;end if;
 update public.clickdesk_360_work_queue set status='done',completed_at=clock_timestamp(),error_code=null,lease_token=null,lease_until=null,updated_at=clock_timestamp() where ticket_id=p_ticket and lease_token=p_lease;
 return true;
end $fn$;
revoke all on function public.finish_vision360_reprocess_six_20261203(text,uuid,jsonb,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.finish_vision360_reprocess_six_20261203(text,uuid,jsonb,text,text,integer,text) to service_role;
commit;
