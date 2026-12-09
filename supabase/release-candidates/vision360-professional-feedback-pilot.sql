-- One authorized comparison for the real, previously completed ticket 1090725.
-- No queue reset, no new schedule, no change to audit conclusions or validation_status.
create table if not exists vision360_batch_private.professional_feedback_pilot(
 singleton boolean primary key default true check(singleton),
 state text not null default 'ready' check(state in ('ready','dispatched','running','done','failed')),
 token_hash bytea, expires_at timestamptz, lease uuid, request_id bigint,
 started_at timestamptz, finished_at timestamptz, error_code text,
 source_hash text, transcript_hash text, original_analysis_hash text
);
alter table vision360_batch_private.professional_feedback_pilot enable row level security;
revoke all on vision360_batch_private.professional_feedback_pilot from public,anon,authenticated,service_role;
insert into vision360_batch_private.professional_feedback_pilot(singleton) values(true) on conflict do nothing;

create or replace function vision360_batch_private.professional_pilot_context()
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',q.ticket_id,'name',a.name,'area',l.area,'occurred_date',q.occurred_date,'sentiment',r.sentiment,
 'rated_at',r.rated_at,'original_label',r.original_label,'source_hash',r.source_hash,'last_message_id',l.last_public_message_id,
 'last_public_at',l.last_public_at,'cutoff',c.automatic_evidence->>'exact_rated_at','closed_at',c.automatic_evidence->>'closed_at',
 'source_version',c.automatic_evidence->>'source_version','transcript_hash',k.transcript_hash,
 'original_analysis_hash',encode(extensions.digest(k.analysis::text,'sha256'),'hex'))
 from public.clickdesk_360_work_queue q
 join public.clickdesk_event_ratings r using(ticket_id)
 join public.clickdesk_final_ticket_ledger l using(ticket_id)
 join public.chat_analysts a on a.id=q.analyst_id and a.active and a.team_id=q.team_id
 join public.clickdesk_qualitative_analyses k on k.clickdesk_ticket_id=q.ticket_id and k.analyst_id=q.analyst_id
 join vision360_batch_private.cohort c using(ticket_id)
 where q.ticket_id='1090725' and q.status='done' and q.attempts=1 and q.lease_token is null
 and k.validation_status='pending' and k.occurred_date=q.occurred_date and k.satisfaction_label=q.satisfaction_label
 and k.analysis->>'_analysis_version'='3' and k.analysis->>'_two_independent_readings'='true' and k.analysis->>'exclusion_eligible'='false'
 and not (k.analysis ? 'professional_feedback')
 and r.analyst_id=q.analyst_id and r.team_id=q.team_id and r.sentiment=q.satisfaction_label and r.original_label in ('Bom','Ótimo','Ruim','Péssimo')
 and l.analyst_id=q.analyst_id and l.team_id=q.team_id and l.occurred_date=q.occurred_date and l.satisfaction_label=q.satisfaction_label and not l.rating_timestamp_warning
 and c.source_hash=r.source_hash and c.analyst_id=q.analyst_id and c.team_id=q.team_id and c.rated_at=r.rated_at
 and c.last_message_id=l.last_public_message_id and c.automatic_evidence->>'ledger_version'=l.evidence_version
 and c.automatic_evidence->>'last_public_at' is not null and (c.automatic_evidence->>'last_public_at')::timestamptz=l.last_public_at
 and k.analysis->'_source_coverage'->>'rating_hash'=r.source_hash
 and k.analysis->'_source_coverage'->>'version'=c.automatic_evidence->>'source_version'
 and k.analysis->'_source_coverage'->>'exact_rating_at'=c.automatic_evidence->>'exact_rated_at'
 and k.analysis->'_source_coverage'->>'exact_closed_at'=c.automatic_evidence->>'closed_at'
 and k.transcript_hash ~ '^[a-f0-9]{64}$'
 and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=q.ticket_id)
 and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.analyst_id=r.analyst_id and v.team_id=r.team_id and v.rated_at=r.rated_at and v.occurred_date=r.occurred_date and v.source_hash=r.source_hash and v.original_label=r.original_label and v.sentiment=r.sentiment);
$$;
revoke all on function vision360_batch_private.professional_pilot_context() from public,anon,authenticated,service_role;

create or replace function vision360_batch_private.dispatch_professional_pilot()
returns text language plpgsql set search_path='' as $$
declare d vision360_batch_private.professional_feedback_pilot; ctx jsonb; token text; rid bigint;
begin
 select * into d from vision360_batch_private.professional_feedback_pilot where singleton for update;
 if not found or d.state<>'ready' then return 'not_ready'; end if;
 if exists(select 1 from vision360_batch_private.recovery_dispatch where singleton and enabled) or exists(select 1 from public.clickdesk_360_work_queue where status='processing') then return 'busy'; end if;
 ctx:=vision360_batch_private.professional_pilot_context();
 if ctx is null then return 'evidence_unavailable'; end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 rid:=net.http_get(url=>'https://painel-telefone.vercel.app/api/clickdesk/vision360-worker?professional_pilot=1',headers=>jsonb_build_object('X-Vision360-Professional-Pilot',token,'Accept','application/json'),timeout_milliseconds=>295000);
 update vision360_batch_private.professional_feedback_pilot set state='dispatched',token_hash=extensions.digest(token,'sha256'),expires_at=clock_timestamp()+interval '90 seconds',request_id=rid,source_hash=ctx->>'source_hash',transcript_hash=ctx->>'transcript_hash',original_analysis_hash=ctx->>'original_analysis_hash' where singleton;
 return 'dispatched';
end $$;
revoke all on function vision360_batch_private.dispatch_professional_pilot() from public,anon,authenticated,service_role;

create or replace function public.claim_vision360_professional_pilot(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d vision360_batch_private.professional_feedback_pilot; ctx jsonb; token uuid;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return null; end if;
 select * into d from vision360_batch_private.professional_feedback_pilot where singleton for update;
 if not found or d.state<>'dispatched' or d.expires_at<=clock_timestamp() or d.token_hash is distinct from extensions.digest(p_token,'sha256') then return null; end if;
 ctx:=vision360_batch_private.professional_pilot_context();
 if ctx is null or ctx->>'source_hash' is distinct from d.source_hash or ctx->>'transcript_hash' is distinct from d.transcript_hash or ctx->>'original_analysis_hash' is distinct from d.original_analysis_hash then
 update vision360_batch_private.professional_feedback_pilot set state='failed',token_hash=null,finished_at=clock_timestamp(),error_code='source_changed' where singleton; return null; end if;
 token:=gen_random_uuid();
 update vision360_batch_private.professional_feedback_pilot set state='running',token_hash=null,lease=token,expires_at=clock_timestamp()+interval '5 minutes',started_at=clock_timestamp() where singleton;
 return ctx||jsonb_build_object('lease',token);
end $$;
revoke all on function public.claim_vision360_professional_pilot(text) from public,anon,authenticated;
grant execute on function public.claim_vision360_professional_pilot(text) to service_role;

create or replace function public.finish_vision360_professional_pilot(p_lease uuid,p_feedback jsonb,p_error text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare d vision360_batch_private.professional_feedback_pilot; ctx jsonb;
begin
 select * into d from vision360_batch_private.professional_feedback_pilot where singleton for update;
 if not found or d.state<>'running' or d.lease is distinct from p_lease or d.expires_at<=clock_timestamp() then return false;end if;
 if p_error is not null then
 update vision360_batch_private.professional_feedback_pilot set state='failed',lease=null,finished_at=clock_timestamp(),error_code=case when p_error ~ '^[a-z0-9_]{1,80}$' then p_error else 'pilot_failed' end where singleton;return true;end if;
 ctx:=vision360_batch_private.professional_pilot_context();
 if ctx is null or ctx->>'source_hash' is distinct from d.source_hash or ctx->>'transcript_hash' is distinct from d.transcript_hash or ctx->>'original_analysis_hash' is distinct from d.original_analysis_hash then return false;end if;
 if jsonb_typeof(p_feedback) is distinct from 'object' or p_feedback->>'version' is distinct from '1' or p_feedback->>'scope' is distinct from 'development_only'
 or p_feedback->>'transcript_hash' is distinct from d.transcript_hash or p_feedback->>'rating_hash' is distinct from d.source_hash
 or jsonb_typeof(p_feedback->'context') is distinct from 'object'
 or jsonb_typeof(p_feedback->'maintain') is distinct from 'array' or jsonb_typeof(p_feedback->'improve') is distinct from 'array'
 or jsonb_typeof(p_feedback->'next_steps') is distinct from 'array' or jsonb_typeof(p_feedback->'factors') is distinct from 'array' then return false;end if;
 -- Compare-and-set only the new report, never replace the previous audit.
 update public.clickdesk_qualitative_analyses k set analysis=k.analysis||jsonb_build_object('professional_feedback',p_feedback)
 where k.clickdesk_ticket_id='1090725' and k.validation_status='pending' and k.transcript_hash=d.transcript_hash and not (k.analysis?'professional_feedback')
 and encode(extensions.digest(k.analysis::text,'sha256'),'hex')=d.original_analysis_hash;
 if not found then return false;end if;
 update vision360_batch_private.professional_feedback_pilot set state='done',lease=null,finished_at=clock_timestamp(),error_code=null where singleton;
 return true;
end $$;
revoke all on function public.finish_vision360_professional_pilot(uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.finish_vision360_professional_pilot(uuid,jsonb,text) to service_role;
