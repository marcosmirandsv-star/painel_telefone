-- Candidate only: do not apply until the corrected worker and all readers use this contract.
-- The RPC is a service-role-only transition; it never deletes historical credit.
create table public.clickdesk_credit_decision_audit (
 ticket_id text not null,
 observed_at timestamptz not null,
 source_version timestamptz not null,
 decision text not null check (decision in ('invalid','valid')),
 reason text not null,
 evidence_hash text not null check (evidence_hash ~ '^[a-f0-9]{64}$'),
 ledger_updated_at timestamptz not null,
 previous_credit jsonb not null,
 primary key(ticket_id,observed_at)
);
create or replace function public.apply_clickdesk_credit_decision(
 p_ticket_id text, p_expected_ledger_updated_at timestamptz,
 p_source_version timestamptz, p_observed_at timestamptz,
 p_decision text, p_reason text, p_evidence_hash text, p_history_complete boolean
) returns text language plpgsql security invoker set search_path = '' as $$
declare
 l public.clickdesk_final_ticket_ledger%rowtype;
 a public.clickdesk_credit_decision_audit%rowtype;
 pending_row public.clickdesk_final_ticket_pending%rowtype;
 inventory_version timestamptz;
begin
 if p_ticket_id is null or p_ticket_id !~ '^[0-9]{1,25}$'
 or p_expected_ledger_updated_at is null or p_source_version is null or p_observed_at is null
 or p_history_complete is distinct from true or p_evidence_hash is null or p_evidence_hash !~ '^[a-f0-9]{64}$'
 or p_observed_at > clock_timestamp()+interval '1 minute' or p_observed_at < p_source_version
 or not coalesce((p_decision='invalid' and p_reason in ('open_or_reopened','closed_by_ai','closed_by_system','outside_scope'))
   or (p_decision='valid' and p_reason='human_closure_verified'),false)
 then return 'invalid_evidence'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('clickdesk-credit:'||p_ticket_id,0));
 select * into l from public.clickdesk_final_ticket_ledger where ticket_id=p_ticket_id for update;
 if not found then return 'no_existing_credit'; end if;
 if l.updated_at is distinct from p_expected_ledger_updated_at then return 'ledger_changed'; end if;
 select max(source_updated_at) into inventory_version from public.clickdesk_period_inventory_candidates where ticket_id=p_ticket_id;
 if inventory_version is null or inventory_version>p_source_version then return 'stale_or_missing_inventory'; end if;
 select * into a from public.clickdesk_credit_decision_audit where ticket_id=p_ticket_id order by observed_at desc limit 1;
 if found then
  if a.decision=p_decision and a.reason=p_reason and a.source_version=p_source_version and a.evidence_hash=p_evidence_hash then return 'already_applied'; end if;
  if a.observed_at>=p_observed_at or a.source_version>p_source_version then return 'stale_decision'; end if;
 end if;
 select * into pending_row from public.clickdesk_final_ticket_pending where ticket_id=p_ticket_id for update;
 if found and pending_row.checked_at>p_observed_at then return 'newer_pending_evidence'; end if;
 if p_decision='valid' then
  if a.decision is distinct from 'invalid' then return 'no_invalid_credit'; end if;
  -- A newly verified row from the corrected worker must precede restoration.
  -- The legacy worker's evidence_source cannot clear this audited invalidation.
  if l.evidence_source is distinct from 'clickdesk_closure_v2'
     or l.verified_at<=a.observed_at or l.verified_at>p_observed_at
     or not coalesce(l.evidence_version=p_source_version::text or l.evidence_version::timestamptz=p_source_version,false)
  then return 'fresh_verified_credit_required'; end if;
  if pending_row.ticket_id is not null and pending_row.evidence_source is distinct from 'clickdesk_credit_decision_v1' then return 'unrelated_pending'; end if;
 else
  if pending_row.ticket_id is not null and pending_row.evidence_source is distinct from 'clickdesk_credit_decision_v1' then return 'unrelated_pending'; end if;
 end if;
 insert into public.clickdesk_credit_decision_audit(ticket_id,observed_at,source_version,decision,reason,evidence_hash,ledger_updated_at,previous_credit)
 values(p_ticket_id,p_observed_at,p_source_version,p_decision,p_reason,p_evidence_hash,l.updated_at,to_jsonb(l));
 if p_decision='invalid' then
  insert into public.clickdesk_final_ticket_pending(ticket_id,reason,evidence_source,checked_at)
  values(p_ticket_id,p_reason,'clickdesk_credit_decision_v1',p_observed_at)
  on conflict(ticket_id) do update set reason=excluded.reason,evidence_source=excluded.evidence_source,checked_at=excluded.checked_at;
 else
  delete from public.clickdesk_final_ticket_pending where ticket_id=p_ticket_id and evidence_source='clickdesk_credit_decision_v1';
 end if;
 return 'applied';
exception when invalid_datetime_format or datetime_field_overflow then return 'invalid_evidence_version';
end;
$$;
alter table public.clickdesk_credit_decision_audit enable row level security;
revoke all on public.clickdesk_credit_decision_audit from public, anon, authenticated;
grant select,insert on public.clickdesk_credit_decision_audit to service_role;
revoke all on function public.apply_clickdesk_credit_decision(text,timestamptz,timestamptz,timestamptz,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.apply_clickdesk_credit_decision(text,timestamptz,timestamptz,timestamptz,text,text,text,boolean) to service_role;
-- Reader gate: keep pending exclusion AND latest audit decision <> invalid.
-- All writers must use the corrected contract before enabling it; old workers
-- can otherwise clear pending rows without fresh closure evidence.
