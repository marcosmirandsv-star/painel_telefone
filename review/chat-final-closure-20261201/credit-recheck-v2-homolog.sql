-- Homologation-first. Existing-credit revalidation, no dashboard source switch.
create table public.clickdesk_credit_decision_audit (
 ticket_id text not null, observed_at timestamptz not null, source_version timestamptz not null,
 decision text not null check(decision in ('invalid','valid')), reason text not null,
 evidence_hash text not null check(evidence_hash ~ '^[a-f0-9]{64}$'),
 ledger_updated_at timestamptz not null, previous_credit jsonb not null,
 primary key(ticket_id,observed_at)
);
create table public.clickdesk_credit_recheck_state (
 ticket_id text primary key, source_version timestamptz not null,
 checked_at timestamptz not null, decision text not null check(decision in ('valid','invalid','review')),
 reason text not null, evidence_hash text not null check(evidence_hash ~ '^[a-f0-9]{64}$'),
 retry_at timestamptz
);
alter table public.clickdesk_credit_decision_audit enable row level security;
alter table public.clickdesk_credit_recheck_state enable row level security;
revoke all on public.clickdesk_credit_decision_audit,public.clickdesk_credit_recheck_state from public,anon,authenticated;
grant select,insert on public.clickdesk_credit_decision_audit to service_role;
grant select,insert,update on public.clickdesk_credit_recheck_state to service_role;

create function public.get_clickdesk_credit_recheck_batch(p_period text,p_limit integer default 4)
returns jsonb language sql stable security invoker set search_path='' as $$
with candidates as materialized (
 select l.ticket_id,l.updated_at as expected_ledger_updated_at,l.occurred_date,
        i.source_updated_at,s.checked_at,s.decision,s.source_version,
        (s.ticket_id is null) as first_check
 from public.clickdesk_final_ticket_ledger l
 join lateral (select max(c.source_updated_at) source_updated_at from public.clickdesk_period_inventory_candidates c where c.ticket_id=l.ticket_id) i on i.source_updated_at is not null
 left join public.clickdesk_credit_recheck_state s on s.ticket_id=l.ticket_id
 where p_period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'
 and to_char(l.occurred_date,'YYYY-MM')=p_period
 and (s.ticket_id is null or i.source_updated_at>s.source_version or (s.decision='review' and s.retry_at<=now()))
), batch as (
 select ticket_id,expected_ledger_updated_at,source_updated_at
 from candidates order by (source_updated_at>expected_ledger_updated_at) desc,checked_at nulls first,occurred_date desc,ticket_id
 limit least(greatest(coalesce(p_limit,4),1),8)
)
select jsonb_build_object('backlog',(select count(*) from candidates),'candidates',coalesce((select jsonb_agg(to_jsonb(batch)) from batch),'[]'::jsonb));
$$;
revoke all on function public.get_clickdesk_credit_recheck_batch(text,integer) from public,anon,authenticated;
grant execute on function public.get_clickdesk_credit_recheck_batch(text,integer) to service_role;

create function public.protect_clickdesk_invalid_credit_pending()
returns trigger language plpgsql security invoker set search_path='' as $$
declare a public.clickdesk_credit_decision_audit%rowtype; id text;
begin
 id:=case when tg_op='DELETE' then old.ticket_id else new.ticket_id end;
 if tg_op='UPDATE' and new.ticket_id is distinct from old.ticket_id then raise exception 'pending_ticket_identity_immutable'; end if;
 select * into a from public.clickdesk_credit_decision_audit where ticket_id=id order by observed_at desc limit 1;
 if a.decision='invalid' then
  if tg_op='DELETE' then return null;end if;
  if new.evidence_source is distinct from 'clickdesk_credit_decision_v2' or new.reason is distinct from a.reason or new.checked_at is distinct from a.observed_at then
   if tg_op='INSERT' then new.evidence_source:='clickdesk_credit_decision_v2';new.reason:=a.reason;new.checked_at:=a.observed_at;return new;end if;
   return null;
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function public.protect_clickdesk_invalid_credit_pending() from public,anon,authenticated;
grant execute on function public.protect_clickdesk_invalid_credit_pending() to service_role;
create trigger protect_clickdesk_invalid_credit_pending before insert or update or delete on public.clickdesk_final_ticket_pending for each row execute function public.protect_clickdesk_invalid_credit_pending();

create function public.protect_clickdesk_audited_ledger()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.clickdesk_credit_decision_audit where ticket_id=old.ticket_id) then
  if tg_op='DELETE' then return null;end if;
  if new.evidence_source is distinct from 'clickdesk_closure_v2' then return null;end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function public.protect_clickdesk_audited_ledger() from public,anon,authenticated;
grant execute on function public.protect_clickdesk_audited_ledger() to service_role;
create trigger protect_clickdesk_audited_ledger before update or delete on public.clickdesk_final_ticket_ledger for each row execute function public.protect_clickdesk_audited_ledger();

create function public.apply_clickdesk_credit_recheck_v2(
 p_ticket_id text,p_expected_ledger_updated_at timestamptz,p_source_version timestamptz,
 p_observed_at timestamptz,p_decision text,p_reason text,p_evidence_hash text,p_history_complete boolean,p_credit jsonb default null
) returns text language plpgsql security invoker set search_path='' as $$
declare l public.clickdesk_final_ticket_ledger%rowtype; a public.clickdesk_credit_decision_audit%rowtype;
 s public.clickdesk_credit_recheck_state%rowtype; pr public.clickdesk_final_ticket_pending%rowtype; inv timestamptz;
begin
 if p_ticket_id is null or p_ticket_id !~ '^[0-9]{1,25}$' or p_expected_ledger_updated_at is null or p_source_version is null
 or p_observed_at is null or p_observed_at>clock_timestamp()+interval '1 minute' or p_observed_at<p_source_version
 or p_evidence_hash is null or p_evidence_hash !~ '^[a-f0-9]{64}$' or coalesce(length(p_reason),0) not between 1 and 120
 or not coalesce(p_decision='review' or (p_history_complete is true and ((p_decision='invalid' and p_reason in ('open_or_reopened','closed_by_ai','closed_by_system','outside_scope')) or (p_decision='valid' and p_reason='human_closure_verified'))),false)
 then return 'invalid_evidence';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('clickdesk-credit:'||p_ticket_id,0));
 select * into l from public.clickdesk_final_ticket_ledger where ticket_id=p_ticket_id for update;
 if not found then return 'no_existing_credit';end if;
 select * into s from public.clickdesk_credit_recheck_state where ticket_id=p_ticket_id for update;
 if found then
  if s.source_version=p_source_version and s.decision=p_decision and s.reason=p_reason and s.evidence_hash=p_evidence_hash and p_decision<>'review' then return 'already_applied';end if;
  if s.checked_at>=p_observed_at or s.source_version>p_source_version then return 'stale_decision';end if;
 end if;
 if l.updated_at is distinct from p_expected_ledger_updated_at then return 'ledger_changed';end if;
 select max(source_updated_at) into inv from public.clickdesk_period_inventory_candidates where ticket_id=p_ticket_id;
 if inv is null or inv>p_source_version then return 'stale_or_missing_inventory';end if;
 select * into pr from public.clickdesk_final_ticket_pending where ticket_id=p_ticket_id for update;
 if found and pr.checked_at>p_observed_at then return 'newer_pending_evidence';end if;
 if p_decision='valid' then
  if jsonb_typeof(p_credit) is distinct from 'object' or not coalesce(p_credit->>'ticket_id'=p_ticket_id,false)
   or coalesce(length(p_credit->>'last_public_message_id'),0)=0
   or p_credit->>'last_public_at' is null or p_credit->>'occurred_date' is null
   or (p_credit->>'satisfaction_label' is not null and p_credit->>'satisfaction_label' not in ('positive','negative'))
   or not exists(select 1 from public.chat_analysts x where x.id=(p_credit->>'analyst_id')::uuid and x.team_id=(p_credit->>'team_id')::uuid and x.active)
   or (p_credit->>'last_public_at')::timestamptz>p_observed_at
  then return 'invalid_credit_payload';end if;
 end if;
 if p_decision<>'review' then
  insert into public.clickdesk_credit_decision_audit values(p_ticket_id,p_observed_at,p_source_version,p_decision,p_reason,p_evidence_hash,l.updated_at,to_jsonb(l));
  if p_decision='invalid' then
   insert into public.clickdesk_final_ticket_pending(ticket_id,reason,evidence_source,checked_at) values(p_ticket_id,p_reason,'clickdesk_credit_decision_v2',p_observed_at)
   on conflict(ticket_id) do update set reason=excluded.reason,evidence_source=excluded.evidence_source,checked_at=excluded.checked_at;
  else
   update public.clickdesk_final_ticket_ledger set analyst_id=(p_credit->>'analyst_id')::uuid,team_id=(p_credit->>'team_id')::uuid,
    last_public_message_id=p_credit->>'last_public_message_id',last_public_at=(p_credit->>'last_public_at')::timestamptz,
    occurred_date=(p_credit->>'occurred_date')::date,area=p_credit->>'area',satisfaction_label=p_credit->>'satisfaction_label',
    rating_timestamp_warning=coalesce((p_credit->>'rating_timestamp_warning')::boolean,false),
    evidence_source='clickdesk_closure_v2',evidence_version=p_source_version::text,verified_at=p_observed_at,updated_at=p_observed_at
   where ticket_id=p_ticket_id;
   delete from public.clickdesk_final_ticket_pending where ticket_id=p_ticket_id;
  end if;
 end if;
 insert into public.clickdesk_credit_recheck_state values(p_ticket_id,p_source_version,p_observed_at,p_decision,p_reason,p_evidence_hash,case when p_decision='review' then p_observed_at+interval '30 minutes' end)
 on conflict(ticket_id) do update set source_version=excluded.source_version,checked_at=excluded.checked_at,decision=excluded.decision,reason=excluded.reason,evidence_hash=excluded.evidence_hash,retry_at=excluded.retry_at;
 return 'applied';
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then return 'invalid_credit_payload';
end;$$;
revoke all on function public.apply_clickdesk_credit_recheck_v2(text,timestamptz,timestamptz,timestamptz,text,text,text,boolean,jsonb) from public,anon,authenticated;
grant execute on function public.apply_clickdesk_credit_recheck_v2(text,timestamptz,timestamptz,timestamptz,text,text,text,boolean,jsonb) to service_role;
