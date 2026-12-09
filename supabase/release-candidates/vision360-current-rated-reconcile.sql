-- Existing official votes -> existing final-author ledger -> existing work queue.
-- Current month only, no metric writes, no existing ledger or queue reset.
create or replace function public.current_rated_reconcile_candidates(p_limit integer default 12)
returns table(ticket_id text,analyst_id uuid,team_id uuid,occurred_date date,rated_at timestamptz,sentiment text,original_label text,source_hash text)
language sql stable set search_path='' set statement_timeout='5s' as $$
 select r.ticket_id,r.analyst_id,r.team_id,r.occurred_date,r.rated_at,r.sentiment,r.original_label,r.source_hash
 from public.clickdesk_event_ratings r
 join public.chat_analysts a on a.id=r.analyst_id and a.active and a.team_id=r.team_id
 where r.occurred_date between date_trunc('month',now() at time zone 'America/Sao_Paulo')::date and (now() at time zone 'America/Sao_Paulo')::date
 and r.original_label in ('Bom','Ótimo','Ruim','Péssimo') and r.sentiment in ('positive','negative')
 and r.source_hash ~ '^[a-f0-9]{64}$' and r.ticket_id ~ '^[0-9]{1,20}$'
 and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.analyst_id=r.analyst_id and v.team_id=r.team_id and v.occurred_date=r.occurred_date and v.rated_at=r.rated_at and v.sentiment=r.sentiment and v.original_label=r.original_label and v.source_hash=r.source_hash)
 and not exists(select 1 from public.clickdesk_360_work_queue q where q.ticket_id=r.ticket_id)
 and not exists(select 1 from public.clickdesk_qualitative_analyses k where k.clickdesk_ticket_id=r.ticket_id)
 and not exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=r.ticket_id)
 and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=r.ticket_id and (p.evidence_source<>'official_rated_reconcile' or p.checked_at>now()-interval '24 hours'))
 and not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=r.ticket_id and (l.analyst_id<>r.analyst_id or l.team_id<>r.team_id or l.occurred_date<>r.occurred_date or l.satisfaction_label is distinct from r.sentiment or l.rating_timestamp_warning))
 order by (r.sentiment='negative') desc,r.rated_at,r.ticket_id limit greatest(0,least(coalesce(p_limit,0),12))
$$;
create or replace function public.save_current_rated_reconcile(p_ticket text,p_rating_hash text,p_row jsonb)
returns boolean language plpgsql set search_path='' as $$
declare r public.clickdesk_event_ratings; l public.clickdesk_final_ticket_ledger; at_time timestamptz; cutoff timestamptz; closed_at timestamptz;
begin
 -- Recheck official identity under a row lock. Existing evidence is never replaced.
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket for share;
 if not found or r.source_hash is distinct from p_rating_hash or r.source_hash !~ '^[a-f0-9]{64}$'
  or r.occurred_date not between date_trunc('month',now() at time zone 'America/Sao_Paulo')::date and (now() at time zone 'America/Sao_Paulo')::date
  or r.original_label not in ('Bom','Ótimo','Ruim','Péssimo') or r.sentiment not in ('positive','negative')
  or not exists(select 1 from public.chat_analysts a where a.id=r.analyst_id and a.team_id=r.team_id and a.active)
  or not exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.analyst_id=r.analyst_id and v.team_id=r.team_id and v.occurred_date=r.occurred_date and v.rated_at=r.rated_at and v.sentiment=r.sentiment and v.original_label=r.original_label and v.source_hash=r.source_hash)
  or exists(select 1 from public.clickdesk_360_work_queue q where q.ticket_id=p_ticket)
  or exists(select 1 from public.clickdesk_qualitative_analyses k where k.clickdesk_ticket_id=p_ticket)
  or exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=p_ticket)
 then return false; end if;
 -- Record only this routine's own gaps on previously uncredited tickets.
 -- Never flag or change an existing ledger/analysis/queue or another routine's decision.
 if p_row->>'confirmed'='false' then
  if p_row->>'reason' is null or p_row->>'reason' !~ '^[a-z_]{1,64} or p_row->>'analyst_id' is distinct from r.analyst_id::text
  or p_row->>'team_id' is distinct from r.team_id::text or p_row->>'occurred_date' is distinct from r.occurred_date::text
  or p_row->>'satisfaction_label' is distinct from r.sentiment or p_row->>'rating_timestamp_warning' is distinct from 'false'
  or p_row->>'message_id' is null or p_row->>'message_id'='' or p_row->>'source_version' is null or p_row->>'source_version'=''
  or p_row->>'ticket_id' is distinct from p_ticket then return false;end if;
 at_time=(p_row->>'occurred_at')::timestamptz; cutoff=(p_row->>'exact_rated_at')::timestamptz;closed_at=(p_row->>'exact_closed_at')::timestamptz;
 if at_time is null or cutoff is null or closed_at is null or at_time>closed_at or closed_at>=cutoff
  or date_trunc('minute',cutoff)<>date_trunc('minute',r.rated_at) or (at_time at time zone 'America/Sao_Paulo')::date<>r.occurred_date then return false;end if;
 -- Only clear a deferral owned by this routine. Other attribution decisions remain intact.
 if exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=p_ticket and p.evidence_source<>'official_rated_reconcile') then return false;end if;
 select * into l from public.clickdesk_final_ticket_ledger where ticket_id=p_ticket for share;
 if found then
  if l.analyst_id<>r.analyst_id or l.team_id<>r.team_id or l.occurred_date<>r.occurred_date
   or l.satisfaction_label is distinct from r.sentiment or l.last_public_message_id is distinct from p_row->>'message_id'
   or l.last_public_at<>at_time or l.rating_timestamp_warning then return false;end if;
 else
  insert into public.clickdesk_final_ticket_ledger(ticket_id,analyst_id,team_id,last_public_message_id,last_public_at,occurred_date,area,satisfaction_label,rating_timestamp_warning,evidence_source,evidence_version,verified_at,updated_at)
  values(p_ticket,r.analyst_id,r.team_id,p_row->>'message_id',at_time,r.occurred_date,nullif(p_row->>'area',''),r.sentiment,false,'official_rated_reconcile',p_row->>'source_version',clock_timestamp(),clock_timestamp())
  on conflict(ticket_id) do nothing;
  if not found then return false;end if;
 end if;
 -- Existing INSERT trigger queues new ledger rows; repair a missing queue only for the exact matching existing ledger.
 insert into public.clickdesk_360_work_queue(ticket_id,analyst_id,team_id,occurred_date,satisfaction_label)
 values(p_ticket,r.analyst_id,r.team_id,r.occurred_date,r.sentiment) on conflict(ticket_id) do nothing;
 delete from public.clickdesk_final_ticket_pending where ticket_id=p_ticket and evidence_source='official_rated_reconcile';
 return exists(select 1 from public.clickdesk_360_work_queue q where q.ticket_id=p_ticket and q.analyst_id=r.analyst_id and q.team_id=r.team_id and q.occurred_date=r.occurred_date and q.satisfaction_label=r.sentiment);
end $$;
revoke all on function public.current_rated_reconcile_candidates(integer),public.save_current_rated_reconcile(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.current_rated_reconcile_candidates(integer),public.save_current_rated_reconcile(text,text,jsonb) to service_role;

    or exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket) then return false; end if;
  insert into public.clickdesk_final_ticket_pending as p(ticket_id,reason,evidence_source,checked_at)
  values(p_ticket,p_row->>'reason','official_rated_reconcile',clock_timestamp())
  on conflict(ticket_id) do update set reason=excluded.reason,checked_at=excluded.checked_at
  where p.evidence_source='official_rated_reconcile';
  return found;
 end if;
 if p_row->>'confirmed' is distinct from 'true' or p_row->>'analyst_id' is distinct from r.analyst_id::text
  or p_row->>'team_id' is distinct from r.team_id::text or p_row->>'occurred_date' is distinct from r.occurred_date::text
  or p_row->>'satisfaction_label' is distinct from r.sentiment or p_row->>'rating_timestamp_warning' is distinct from 'false'
  or p_row->>'message_id' is null or p_row->>'message_id'='' or p_row->>'source_version' is null or p_row->>'source_version'=''
  or p_row->>'ticket_id' is distinct from p_ticket then return false;end if;
 at_time=(p_row->>'occurred_at')::timestamptz; cutoff=(p_row->>'exact_rated_at')::timestamptz;closed_at=(p_row->>'exact_closed_at')::timestamptz;
 if at_time is null or cutoff is null or closed_at is null or at_time>closed_at or closed_at>=cutoff
  or date_trunc('minute',cutoff)<>date_trunc('minute',r.rated_at) or (at_time at time zone 'America/Sao_Paulo')::date<>r.occurred_date then return false;end if;
 -- Only clear a deferral owned by this routine. Other attribution decisions remain intact.
 if exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=p_ticket and p.evidence_source<>'official_rated_reconcile') then return false;end if;
 select * into l from public.clickdesk_final_ticket_ledger where ticket_id=p_ticket for share;
 if found then
  if l.analyst_id<>r.analyst_id or l.team_id<>r.team_id or l.occurred_date<>r.occurred_date
   or l.satisfaction_label is distinct from r.sentiment or l.last_public_message_id is distinct from p_row->>'message_id'
   or l.last_public_at<>at_time or l.rating_timestamp_warning then return false;end if;
 else
  insert into public.clickdesk_final_ticket_ledger(ticket_id,analyst_id,team_id,last_public_message_id,last_public_at,occurred_date,area,satisfaction_label,rating_timestamp_warning,evidence_source,evidence_version,verified_at,updated_at)
  values(p_ticket,r.analyst_id,r.team_id,p_row->>'message_id',at_time,r.occurred_date,nullif(p_row->>'area',''),r.sentiment,false,'official_rated_reconcile',p_row->>'source_version',clock_timestamp(),clock_timestamp())
  on conflict(ticket_id) do nothing;
  if not found then return false;end if;
 end if;
 -- Existing INSERT trigger queues new ledger rows; repair a missing queue only for the exact matching existing ledger.
 insert into public.clickdesk_360_work_queue(ticket_id,analyst_id,team_id,occurred_date,satisfaction_label)
 values(p_ticket,r.analyst_id,r.team_id,r.occurred_date,r.sentiment) on conflict(ticket_id) do nothing;
 delete from public.clickdesk_final_ticket_pending where ticket_id=p_ticket and evidence_source='official_rated_reconcile';
 return exists(select 1 from public.clickdesk_360_work_queue q where q.ticket_id=p_ticket and q.analyst_id=r.analyst_id and q.team_id=r.team_id and q.occurred_date=r.occurred_date and q.satisfaction_label=r.sentiment);
end $$;
revoke all on function public.current_rated_reconcile_candidates(integer),public.save_current_rated_reconcile(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.current_rated_reconcile_candidates(integer),public.save_current_rated_reconcile(text,text,jsonb) to service_role;
