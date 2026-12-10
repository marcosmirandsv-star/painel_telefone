-- Backoff is based on recorded attempts, not on an untrusted error body.
create or replace function vision360_batch_private.provider_cooldown(p_now timestamptz default clock_timestamp())
returns table(consecutive_failures integer,resume_at timestamptz)
language sql set search_path='' as $$
 with recent as (
  select t.*, row_number() over(order by t.started_at desc,t.lease_token) rn
  from vision360_batch_private.attempts t where t.status in ('done','failed') and t.settled_at is not null
  order by t.started_at desc,t.lease_token limit 5
 ), streak as (
  select count(*)::integer n from recent r where r.status='failed' and r.error_code in ('professional_provider_http_429','professional_provider_http_500','professional_provider_http_502','professional_provider_http_503','professional_provider_http_504','provider_timeout','professional_timeout') and not exists(select 1 from recent prev where prev.rn<r.rn and (prev.status<>'failed' or prev.error_code is null or prev.error_code not in ('professional_provider_http_429','professional_provider_http_500','professional_provider_http_502','professional_provider_http_503','professional_provider_http_504','provider_timeout','professional_timeout')))
 )
 select s.n,case when s.n>0 then (select r.settled_at+case when r.error_code='professional_provider_http_429' or s.n>=3 then interval '30 minutes' when r.attempt_no>=2 then interval '15 minutes' else interval '5 minutes' end from recent r where rn=1) else null end from streak s;
$$;
revoke all on function vision360_batch_private.provider_cooldown(timestamptz) from public,anon,authenticated;
grant execute on function vision360_batch_private.provider_cooldown(timestamptz) to service_role;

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
 and not exists(select 1 from vision360_batch_private.provider_cooldown(now()) b where b.resume_at>now())
 order by (q.status='failed' and exists(select 1 from public.clickdesk_360_verified_conversations s where s.ticket_id=q.ticket_id and s.source_hash=r.source_hash and s.ledger_version=l.evidence_version and s.last_message_id=l.last_public_message_id and s.last_public_at=l.last_public_at and s.expires_at>now())) desc,(q.analyst_requested_at is not null and q.analyst_requested_hash=r.source_hash) desc,case when q.analyst_requested_hash=r.source_hash then q.analyst_requested_at end asc nulls last,(q.satisfaction_label='negative') desc,q.next_attempt_at,q.occurred_date desc,q.ticket_id
 limit 1;
$function$
;
CREATE OR REPLACE FUNCTION vision360_batch_private.dispatch_recovery_tick()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare d vision360_batch_private.recovery_dispatch; response record; token text; rid bigint; b record; failure jsonb; payload jsonb; transient_ok boolean:=false;
begin
 select * into d from vision360_batch_private.recovery_dispatch where singleton for update;
 if not found or not d.enabled then return 'disabled'; end if;
 if d.expires_at is null or d.expires_at<=clock_timestamp() then
  update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='expired' where singleton;
  return 'expired';
 end if;
 if d.request_id is not null then
  select status_code,timed_out,error_msg,content into response from net._http_response where id=d.request_id;
  if not found then
   if d.requested_at>clock_timestamp()-interval '6 minutes' then return 'in_flight'; end if;
   update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='response_missing' where singleton;
   return 'stopped';
  end if;
  if response.status_code is distinct from 200 or coalesce(response.timed_out,false) or response.error_msg is not null then
   -- Only a verified, settled transient Gemini failure with a durable snapshot can resume.
   if response.status_code=503 and not coalesce(response.timed_out,false) and response.error_msg is null and d.token_hash is null then
    begin
     payload:=response.content::jsonb;
     if payload->>'status'='stopped' and payload->>'error'='dispatch_not_confirmed' and jsonb_typeof(payload->'results')='array' then
      failure:=payload->'results'->(-1);
      transient_ok:=failure->>'status'='failed' and failure->>'error_code' in ('professional_provider_http_429','professional_provider_http_500','professional_provider_http_502','professional_provider_http_503','professional_provider_http_504','provider_timeout','professional_timeout')
       and exists(select 1 from vision360_batch_private.attempts t join public.clickdesk_360_work_queue w using(ticket_id) join vision360_batch_private.cohort c using(ticket_id) join public.clickdesk_360_verified_conversations v on v.ticket_id=t.ticket_id and v.source_hash=c.source_hash and v.ledger_version=c.automatic_evidence->>'ledger_version' where t.ticket_id=failure->>'ticket_id' and t.started_at>=d.requested_at and t.status='failed' and t.error_code=failure->>'error_code' and w.status='failed' and w.error_code=t.error_code and w.attempts=t.attempt_no and w.lease_token is null and v.expires_at>clock_timestamp() and v.transcript_hash=encode(extensions.digest(v.transcript_text,'sha256'),'hex'));
     end if;
    exception when others then transient_ok:=false;
    end;
   end if;
   if not coalesce(transient_ok,false) then
    update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='http_failed' where singleton;
    return 'stopped';
   end if;
   update vision360_batch_private.recovery_dispatch set request_id=null,token_hash=null,token_expires_at=null,last_status='provider_backoff' where singleton;
  else
   update vision360_batch_private.recovery_dispatch set request_id=null,token_hash=null,token_expires_at=null,last_status='http_200' where singleton;
  end if;
 end if;
 select * into b from vision360_batch_private.provider_cooldown(clock_timestamp());
 if b.consecutive_failures>=5 then
  update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='provider_circuit_open' where singleton;
  return 'stopped';
 end if;
 if b.resume_at>clock_timestamp() then
  update vision360_batch_private.recovery_dispatch set last_status='provider_backoff' where singleton;
  return 'provider_backoff';
 end if;
 if not exists(select 1 from public.next_vision360_automatic_candidate(null)) then return 'idle'; end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 rid:=net.http_get(url=>'https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',
 headers=>jsonb_build_object('X-Vision360-Dispatch',token,'Accept','application/json'),timeout_milliseconds=>295000);
 update vision360_batch_private.recovery_dispatch set token_hash=extensions.digest(token,'sha256'),token_expires_at=clock_timestamp()+interval '90 seconds',request_id=rid,requested_at=clock_timestamp(),last_status='dispatched' where singleton;
 return 'dispatched';
end $function$
;
