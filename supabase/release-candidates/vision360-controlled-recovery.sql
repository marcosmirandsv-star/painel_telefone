-- Bounded 24-hour recovery experiment. Disabled on installation.
-- No permanent shared credential: a single-use 256-bit token is generated
-- only inside PostgreSQL and transported by pg_net to the production worker.
create table if not exists vision360_batch_private.recovery_dispatch (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 expires_at timestamptz,
 token_hash bytea,
 token_expires_at timestamptz,
 request_id bigint,
 requested_at timestamptz,
 last_status text
);
alter table vision360_batch_private.recovery_dispatch enable row level security;
revoke all on vision360_batch_private.recovery_dispatch from public,anon,authenticated,service_role;
insert into vision360_batch_private.recovery_dispatch(singleton) values(true) on conflict do nothing;

-- Effective cap reverts automatically to 20 when the experiment stops/expires.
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
 and q.status='pending' and q.attempts=0 and q.lease_token is null and q.lease_until is null and q.next_attempt_at<=now()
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
 and not exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=q.ticket_id)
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
-- Candidate selector is invoked by the existing service role; no new client access.
grant select on vision360_batch_private.recovery_dispatch to service_role;

create or replace function public.consume_vision360_dispatch_token(p_token text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then return false; end if;
 update vision360_batch_private.recovery_dispatch
 set token_hash=null,token_expires_at=null
 where singleton and enabled and expires_at>clock_timestamp()
 and request_id is not null and token_expires_at>clock_timestamp()
 and token_hash=extensions.digest(p_token,'sha256');
 return found;
end $$;
revoke all on function public.consume_vision360_dispatch_token(text) from public,anon,authenticated;
grant execute on function public.consume_vision360_dispatch_token(text) to service_role;

create or replace function vision360_batch_private.dispatch_recovery_tick()
returns text language plpgsql set search_path='' as $$
declare d vision360_batch_private.recovery_dispatch; response record; token text; rid bigint;
begin
 select * into d from vision360_batch_private.recovery_dispatch where singleton for update;
 if not found or not d.enabled then return 'disabled'; end if;
 if d.expires_at is null or d.expires_at<=clock_timestamp() then
  update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='expired' where singleton;
  return 'expired';
 end if;
 if d.request_id is not null then
  select status_code,timed_out,error_msg into response from net._http_response where id=d.request_id;
  if not found then
   if d.requested_at>clock_timestamp()-interval '6 minutes' then return 'in_flight'; end if;
   update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='response_missing' where singleton;
   return 'stopped';
  end if;
  if response.status_code is distinct from 200 or coalesce(response.timed_out,false) or response.error_msg is not null then
   update vision360_batch_private.recovery_dispatch set enabled=false,token_hash=null,token_expires_at=null,last_status='http_failed' where singleton;
   return 'stopped';
  end if;
  update vision360_batch_private.recovery_dispatch set request_id=null,token_hash=null,token_expires_at=null,last_status='http_200' where singleton;
 end if;
 if not exists(select 1 from public.next_vision360_automatic_candidate(null)) then return 'idle'; end if;
 token:=encode(extensions.gen_random_bytes(32),'hex');
 rid:=net.http_get(url=>'https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',
 headers=>jsonb_build_object('X-Vision360-Dispatch',token,'Accept','application/json'),timeout_milliseconds=>295000);
 update vision360_batch_private.recovery_dispatch set token_hash=extensions.digest(token,'sha256'),token_expires_at=clock_timestamp()+interval '90 seconds',request_id=rid,requested_at=clock_timestamp(),last_status='dispatched' where singleton;
 return 'dispatched';
end $$;
revoke all on function vision360_batch_private.dispatch_recovery_tick() from public,anon,authenticated,service_role;
