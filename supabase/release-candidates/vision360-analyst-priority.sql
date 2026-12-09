alter table public.clickdesk_360_work_queue add column if not exists analyst_requested_at timestamptz, add column if not exists analyst_requested_hash text;
-- Preserve every admission guard and the daily cap. Only eligible pending work can be prioritized.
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
 and q.occurred_date=l.occurred_date and r.occurred_date=q.occurred_date
 and q.satisfaction_label=l.satisfaction_label and q.satisfaction_label=r.sentiment
 and not l.rating_timestamp_warning and l.evidence_version is not null and l.last_public_at<=r.rated_at+interval '59 seconds'
 and r.source_hash ~ '^[a-f0-9]{64}$'
 and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=q.ticket_id)
 and not exists(select 1 from public.clickdesk_qualitative_analyses x where x.clickdesk_ticket_id=q.ticket_id)
 and not exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=q.ticket_id)
 and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=q.ticket_id and v.analyst_id=q.analyst_id and v.team_id=q.team_id and v.rated_at=r.rated_at and v.occurred_date=q.occurred_date and v.sentiment=q.satisfaction_label and v.source_hash=r.source_hash and v.original_label=r.original_label)
 and exists(select 1 from vision360_batch_private.control c where c.singleton and c.enabled
  and (select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone 'America/Sao_Paulo')::date)<least(c.daily_cap,20))
 and not exists(select 1 from public.clickdesk_360_work_queue w where w.status='processing')
 and not exists(select 1 from vision360_batch_private.attempts t where t.status='processing')
 and not exists(select 1 from (select count(*) filter(where t.status='failed') failures,count(*) filter(where t.status in ('done','failed')) settled
 from vision360_batch_private.attempts t where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=t.lease_token and d.classification='terminal_inconclusive_no_ai')) f where f.failures*10>f.settled*3)
 order by (q.analyst_requested_at is not null and q.analyst_requested_hash=r.source_hash) desc,case when q.analyst_requested_hash=r.source_hash then q.analyst_requested_at end asc nulls last,(q.satisfaction_label='negative') desc,q.next_attempt_at,q.occurred_date desc,q.ticket_id
 limit 1;
$function$
;
create or replace function public.prioritize_own_vision360_ticket(p_ticket text,p_analyst uuid,p_start date,p_end date,p_hash text)
returns text language plpgsql set search_path='' as $$
declare w public.clickdesk_360_work_queue;
begin
 if p_start is null or p_end is null or p_end<p_start or p_end-p_start>31 or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return 'awaiting_evidence';end if;
 if not exists(select 1 from public.clickdesk_event_ratings r join public.chat_analysts a on a.id=r.analyst_id and a.active and a.team_id=r.team_id
 join public.clickdesk_official_period_votes v on v.ticket_id=r.ticket_id and v.analyst_id=r.analyst_id and v.team_id=r.team_id and v.source_hash=r.source_hash and v.rated_at=r.rated_at and v.occurred_date=r.occurred_date and v.original_label=r.original_label and v.sentiment=r.sentiment
 where r.ticket_id=p_ticket and r.analyst_id=p_analyst and r.source_hash=p_hash and v.period_start=p_start and v.period_end=p_end and r.original_label in ('Bom','Ótimo','Ruim','Péssimo')) then return 'awaiting_evidence';end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket and analyst_id=p_analyst for update;
 if not found then return 'awaiting_evidence';end if;
 if w.status='processing' then return 'processing';end if;
 if w.status='done' and exists(select 1 from public.clickdesk_qualitative_analyses k where k.clickdesk_ticket_id=p_ticket and k.analyst_id=p_analyst and k.validation_status<>'rejected') then return 'available';end if;
 if w.status<>'pending' or w.attempts<>0 or w.lease_token is not null or w.lease_until is not null or w.next_attempt_at>now() or w.error_code is not null then return 'awaiting_evidence';end if;
 if not exists(select 1 from public.clickdesk_final_ticket_ledger l join public.clickdesk_event_ratings r using(ticket_id)
 where l.ticket_id=p_ticket and l.analyst_id=p_analyst and l.team_id=w.team_id and l.occurred_date=w.occurred_date and l.satisfaction_label=w.satisfaction_label
 and r.source_hash=p_hash and r.analyst_id=p_analyst and r.team_id=w.team_id and r.occurred_date=w.occurred_date and r.sentiment=w.satisfaction_label
 and not l.rating_timestamp_warning and l.evidence_version is not null and l.last_public_at<=r.rated_at+interval '59 seconds')
 or exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=p_ticket)
 or exists(select 1 from public.clickdesk_qualitative_analyses k where k.clickdesk_ticket_id=p_ticket)
 or exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=p_ticket) then return 'awaiting_evidence';end if;
 update public.clickdesk_360_work_queue set analyst_requested_at=case when analyst_requested_hash=p_hash then coalesce(analyst_requested_at,clock_timestamp()) else clock_timestamp() end,analyst_requested_hash=p_hash where ticket_id=p_ticket and analyst_id=p_analyst;
 return 'prioritized';
end $$;
revoke all on function public.prioritize_own_vision360_ticket(text,uuid,date,date,text) from public,anon,authenticated;
grant execute on function public.prioritize_own_vision360_ticket(text,uuid,date,date,text) to service_role;
