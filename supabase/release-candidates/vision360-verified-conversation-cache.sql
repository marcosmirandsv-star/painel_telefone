-- Store only redacted public text up to the verified rating; never raw attachments or internal notes.
create table if not exists public.clickdesk_360_verified_conversations (
 ticket_id text not null,source_hash text not null,ledger_version text not null,source_version text not null,
 last_message_id text not null,last_public_at timestamptz not null,exact_rated_at text not null,closed_at text not null,
 transcript_text text not null,transcript_hash text not null,coverage jsonb not null,
 captured_at timestamptz not null default clock_timestamp(),expires_at timestamptz not null default (clock_timestamp()+interval '90 days'),
 primary key(ticket_id,source_hash,ledger_version),
 check (source_hash ~ '^[a-f0-9]{64}$' and transcript_hash ~ '^[a-f0-9]{64}$'),
 check (length(transcript_text) between 2 and 1000000)
);
alter table public.clickdesk_360_verified_conversations enable row level security;
revoke all on public.clickdesk_360_verified_conversations from public,anon,authenticated;
grant select,insert,delete on public.clickdesk_360_verified_conversations to service_role;
create or replace function public.save_vision360_verified_conversation(p_ticket text,p_lease uuid,p_transcript text,p_hash text,p_coverage jsonb)
returns boolean language plpgsql set search_path='' as $$
declare c vision360_batch_private.cohort; w public.clickdesk_360_work_queue; s jsonb; a jsonb;
begin
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.status<>'processing' or w.lease_token is distinct from p_lease or w.lease_until<=clock_timestamp() or w.satisfaction_label not in ('positive','negative') then return false;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or c.automatic_evidence is null or c.analyst_id<>w.analyst_id or c.team_id<>w.team_id or c.occurred_date<>w.occurred_date or c.satisfaction_label<>w.satisfaction_label then return false;end if;
 a:=c.automatic_evidence;
 if p_transcript is null or length(p_transcript) not between 2 and 1000000 or p_hash is distinct from encode(extensions.digest(p_transcript,'sha256'),'hex') then return false;end if;
 if p_coverage->>'rating_hash' is distinct from c.source_hash or p_coverage->>'version' is distinct from a->>'source_version' or p_coverage->>'exact_rating_at' is distinct from a->>'exact_rated_at' or p_coverage->>'exact_closed_at' is distinct from a->>'closed_at' or p_coverage->>'mode' is distinct from 'snapshot_verified' or p_coverage->'text_only' is distinct from 'true'::jsonb or p_coverage->'partial' is distinct from 'true'::jsonb or p_coverage->'exhaustive' is distinct from 'false'::jsonb then return false;end if;
 s:=p_transcript::jsonb;
 if jsonb_typeof(s) is distinct from 'array' then return false;end if;
 if jsonb_array_length(s)=0 or exists(select 1 from jsonb_array_elements(s) m where m->>'visibility' is distinct from 'public' or coalesce(m->>'id','')='' or jsonb_typeof(m->'text') is distinct from 'string' or coalesce(m->>'timestamp','')='' or (m->>'timestamp')::timestamptz >= (a->>'exact_rated_at')::timestamptz) then return false;end if;
 if not exists(select 1 from public.clickdesk_final_ticket_ledger l join public.clickdesk_event_ratings r using(ticket_id) where l.ticket_id=p_ticket and l.analyst_id=c.analyst_id and l.team_id=c.team_id and l.occurred_date=c.occurred_date and l.evidence_version=a->>'ledger_version' and l.last_public_message_id=c.last_message_id and l.last_public_at=(a->>'last_public_at')::timestamptz and not l.rating_timestamp_warning and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id and r.rated_at=c.rated_at and r.sentiment=c.satisfaction_label and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=l.ticket_id)) then return false;end if;
 delete from public.clickdesk_360_verified_conversations where expires_at<=clock_timestamp();
 insert into public.clickdesk_360_verified_conversations(ticket_id,source_hash,ledger_version,source_version,last_message_id,last_public_at,exact_rated_at,closed_at,transcript_text,transcript_hash,coverage) values(p_ticket,c.source_hash,a->>'ledger_version',a->>'source_version',c.last_message_id,(a->>'last_public_at')::timestamptz,a->>'exact_rated_at',a->>'closed_at',p_transcript,p_hash,p_coverage) on conflict do nothing;
 return exists(select 1 from public.clickdesk_360_verified_conversations v where v.ticket_id=p_ticket and v.source_hash=c.source_hash and v.ledger_version=a->>'ledger_version' and v.source_version=a->>'source_version' and v.transcript_hash=p_hash and v.transcript_text=p_transcript and v.coverage=p_coverage and v.expires_at>clock_timestamp());
end;$$;
revoke all on function public.save_vision360_verified_conversation(text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_vision360_verified_conversation(text,uuid,text,text,jsonb) to service_role;
CREATE OR REPLACE FUNCTION public.next_vision360_automatic_candidate(p_ticket text DEFAULT NULL::text)
 RETURNS TABLE(ticket_id text, analyst_id uuid, team_id uuid, occurred_date date, satisfaction_label text, analyst_name text, rated_at timestamp with time zone, source_hash text, last_public_message_id text, last_public_at timestamp with time zone, evidence_version text, original_label text)
 LANGUAGE sql
 SET search_path TO ''
AS $function$
 -- Reconcile only expired leases created by this automatic routine, never restart them.
 with expired as (
  update public.clickdesk_360_work_queue w set status='failed',error_code='worker_lease_expired',lease_token=null,lease_until=null,updated_at=clock_timestamp()
  where p_ticket is null and w.status='processing' and w.lease_until<clock_timestamp()
  and exists(select 1 from vision360_batch_private.cohort c join vision360_batch_private.attempts t using(ticket_id)
   where c.ticket_id=w.ticket_id and c.automatic_evidence is not null and t.lease_token=w.lease_token and t.status='processing')
  returning w.ticket_id
 )
 select q.ticket_id,q.analyst_id,q.team_id,q.occurred_date,q.satisfaction_label,a.name,r.rated_at,r.source_hash,l.last_public_message_id,l.last_public_at,l.evidence_version,r.original_label
 from public.clickdesk_360_work_queue q
 join public.clickdesk_final_ticket_ledger l using(ticket_id)
 join public.clickdesk_event_ratings r using(ticket_id)
 join public.chat_analysts a on a.id=q.analyst_id
 where (p_ticket is null or q.ticket_id=p_ticket)
 and ((q.status='pending' and q.attempts=0) or (q.status='failed' and q.attempts between 1 and 2 and q.error_code in ('professional_provider_http_429','professional_provider_http_500','professional_provider_http_502','professional_provider_http_503','professional_provider_http_504','provider_timeout','professional_timeout') and q.updated_at<=now()-case when q.error_code='professional_provider_http_429' then interval '30 minutes' when q.attempts=2 then interval '15 minutes' else interval '5 minutes' end and exists(select 1 from vision360_batch_private.cohort c join vision360_batch_private.attempts t using(ticket_id) where c.ticket_id=q.ticket_id and c.automatic_evidence is not null and c.source_hash=r.source_hash and c.analyst_id=q.analyst_id and c.team_id=q.team_id and c.occurred_date=q.occurred_date and c.satisfaction_label=q.satisfaction_label and c.rated_at=r.rated_at and c.last_message_id=l.last_public_message_id and c.automatic_evidence->>'ledger_version'=l.evidence_version and t.attempt_no=q.attempts and t.status='failed' and t.error_code=q.error_code))) and q.lease_token is null and q.lease_until is null and q.next_attempt_at<=now()
 and q.satisfaction_label in ('positive','negative') and r.original_label in ('Bom','Ótimo','Ruim','Péssimo')
 and q.analyst_id=l.analyst_id and q.analyst_id=r.analyst_id
 and q.team_id=l.team_id and q.team_id=r.team_id and a.team_id=q.team_id and a.active
 and q.occurred_date=l.occurred_date
 and (r.occurred_date=q.occurred_date or (r.occurred_date>q.occurred_date and (r.rated_at at time zone 'America/Sao_Paulo')::date=r.occurred_date and (l.last_public_at at time zone 'America/Sao_Paulo')::date=l.occurred_date))
 and q.satisfaction_label=l.satisfaction_label and q.satisfaction_label=r.sentiment
 and not l.rating_timestamp_warning and l.evidence_version is not null and l.last_public_at<=r.rated_at+interval '59 seconds'
 and r.source_hash ~ '^[a-f0-9]{64}$'
 and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=q.ticket_id)
 and not exists(select 1 from public.clickdesk_qualitative_analyses x where x.clickdesk_ticket_id=q.ticket_id)
 and (q.status='failed' or not exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=q.ticket_id))
 and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=q.ticket_id and v.analyst_id=q.analyst_id and v.team_id=q.team_id and v.rated_at=r.rated_at and v.occurred_date=r.occurred_date and v.sentiment=q.satisfaction_label and v.source_hash=r.source_hash and v.original_label=r.original_label)
 and exists(select 1 from vision360_batch_private.control c where c.singleton and c.enabled
  and (select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone 'America/Sao_Paulo')::date)<least(c.daily_cap,case when exists(select 1 from vision360_batch_private.recovery_dispatch d where d.singleton and d.enabled and d.expires_at>now()) then 50 else 20 end))
 and not exists(select 1 from public.clickdesk_360_work_queue w where w.status='processing')
 and not exists(select 1 from vision360_batch_private.attempts t where t.status='processing')
 and not exists(select 1 from (select count(*) filter(where t.status='failed') failures,count(*) filter(where t.status in ('done','failed')) settled
 from vision360_batch_private.attempts t where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=t.lease_token and d.classification='terminal_inconclusive_no_ai')) f where f.failures*10>f.settled*3)
 order by (q.analyst_requested_at is not null and q.analyst_requested_hash=r.source_hash) desc,case when q.analyst_requested_hash=r.source_hash then q.analyst_requested_at end asc nulls last,(q.satisfaction_label='negative') desc,q.next_attempt_at,q.occurred_date desc,q.ticket_id
 limit 1;
$function$
;
CREATE OR REPLACE FUNCTION public.claim_vision360_automatic_work(p_ticket text, p_rating_hash text, p_exact_rated_at text, p_closed_at text, p_last_message_id text, p_last_public_at timestamp with time zone, p_ledger_version text, p_source_version text)
 RETURNS SETOF clickdesk_360_work_queue
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c record; ctl vision360_batch_private.control; w public.clickdesk_360_work_queue; token uuid; exact_at timestamptz; closed_at timestamptz;
begin
 if p_ticket is null or p_rating_hash is null or p_exact_rated_at is null or p_closed_at is null or p_last_message_id is null or p_last_public_at is null or p_ledger_version is null or p_source_version is null then return;end if;
 exact_at:=p_exact_rated_at::timestamptz;closed_at:=p_closed_at::timestamptz;
 if p_last_public_at>closed_at or closed_at>=exact_at then return;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return;end if;
 select * into w from public.clickdesk_360_work_queue q where q.ticket_id=p_ticket for update;
 if not found or w.lease_token is not null or not ((w.status='pending' and w.attempts=0) or (w.status='failed' and w.attempts between 1 and 2 and w.error_code in ('professional_provider_http_429','professional_provider_http_500','professional_provider_http_502','professional_provider_http_503','professional_provider_http_504','provider_timeout','professional_timeout'))) then return;end if;
 select * into c from public.next_vision360_automatic_candidate(p_ticket);
 if not found or c.source_hash is distinct from p_rating_hash or c.last_public_message_id is distinct from p_last_message_id
 or c.last_public_at is distinct from p_last_public_at or c.evidence_version is distinct from p_ledger_version
 or date_trunc('minute',c.rated_at)<>date_trunc('minute',exact_at) then return;end if;
 token:=gen_random_uuid();
 if w.attempts=0 then
 insert into vision360_batch_private.cohort(ticket_id,source_hash,analyst_id,team_id,occurred_date,satisfaction_label,rated_at,last_message_id,automatic_evidence)
 values(p_ticket,p_rating_hash,c.analyst_id,c.team_id,c.occurred_date,c.satisfaction_label,c.rated_at,c.last_public_message_id,
 jsonb_build_object('ledger_version',p_ledger_version,'last_public_at',p_last_public_at,'exact_rated_at',p_exact_rated_at,'closed_at',p_closed_at,'source_version',p_source_version,'original_label',c.original_label));
 else
 if not exists(select 1 from vision360_batch_private.cohort prior where prior.ticket_id=p_ticket and prior.source_hash=p_rating_hash and prior.automatic_evidence=jsonb_build_object('ledger_version',p_ledger_version,'last_public_at',p_last_public_at,'exact_rated_at',p_exact_rated_at,'closed_at',p_closed_at,'source_version',p_source_version,'original_label',c.original_label)) then return;end if;
 end if;
 insert into vision360_batch_private.attempts(lease_token,ticket_id,attempt_no,started_day,status)
 values(token,p_ticket,w.attempts+1,(clock_timestamp() at time zone 'America/Sao_Paulo')::date,'processing');
 return query update public.clickdesk_360_work_queue q set status='processing',attempts=w.attempts+1,lease_token=token,lease_until=clock_timestamp()+interval '5 minutes',error_code=null,updated_at=clock_timestamp()
 where q.ticket_id=p_ticket and q.status=w.status and q.attempts=w.attempts and q.lease_token is null returning q.*;
end;$function$
;
