-- Candidate: install after audit table/RPC and before enabling the new worker.
-- Keep an audited invalid credit ineligible even when a legacy worker clears pending.
create or replace function public.protect_clickdesk_invalid_credit_pending()
returns trigger language plpgsql security invoker set search_path='' as $$
declare current_decision public.clickdesk_credit_decision_audit%rowtype; id text;
begin
 id:=case when tg_op='DELETE' then old.ticket_id else new.ticket_id end;
 if tg_op='UPDATE' and new.ticket_id is distinct from old.ticket_id then
  raise exception 'pending_ticket_identity_immutable';
 end if;
 select * into current_decision from public.clickdesk_credit_decision_audit
 where ticket_id=id order by observed_at desc limit 1;
 if current_decision.decision='invalid' then
  if tg_op='DELETE' then return null; end if;
  if new.evidence_source is distinct from 'clickdesk_credit_decision_v1'
   or new.reason is distinct from current_decision.reason
   or new.checked_at is distinct from current_decision.observed_at then
    if tg_op='INSERT' then
     new.evidence_source:='clickdesk_credit_decision_v1';
     new.reason:=current_decision.reason;
     new.checked_at:=current_decision.observed_at;
     return new;
    end if;
    return null;
  end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
revoke all on function public.protect_clickdesk_invalid_credit_pending() from public,anon,authenticated;
grant execute on function public.protect_clickdesk_invalid_credit_pending() to service_role;
create trigger protect_clickdesk_invalid_credit_pending before insert or update or delete
on public.clickdesk_final_ticket_pending for each row execute function public.protect_clickdesk_invalid_credit_pending();
-- Legacy ledger updates cannot reactivate an invalid credit while its protected
-- pending marker exists. Keep audit snapshot. Any TRUNCATE/bypass is prohibited.
-- Do not enable until all relevant service-role writes and reader permissions are tested.
