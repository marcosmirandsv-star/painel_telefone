-- Only historical-cycle proof may override the specific attribution pending reason.
alter table public.clickdesk_analyst_direct_evidence add column historical_cycle boolean not null default false;
do $$
declare definition text; anchor text := 'exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=r.ticket_id)';
begin
 select pg_get_functiondef('public.claim_analyst_reading(text,text,uuid,text)'::regprocedure) into definition;
 if position(anchor in definition)=0 then raise exception 'Unexpected claim definition'; end if;
 execute replace(definition,anchor,'exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=r.ticket_id and (p.reason is distinct from ''rated_attribution_unverified'' or r.original_label=''Neutro'' or exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=r.ticket_id) or not exists(select 1 from public.clickdesk_analyst_direct_evidence e where e.ticket_id=r.ticket_id and e.source_hash=r.source_hash and e.analyst_id=r.analyst_id and e.team_id=r.team_id and e.original_label=r.original_label and e.sentiment=r.sentiment and e.rated_at=r.rated_at and e.historical_cycle and e.verified_until>now())))');
end $$;
do $$
declare definition text; anchor text := 'exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=p_ticket)';
begin
 select pg_get_functiondef('public.finish_analyst_reading(text,text,uuid,text,jsonb,text)'::regprocedure) into definition;
 if position(anchor in definition)=0 then raise exception 'Unexpected finish definition'; end if;
 execute replace(definition,anchor,'exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=p_ticket and (p.reason is distinct from ''rated_attribution_unverified'' or x.original_label=''Neutro'' or exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket) or not exists(select 1 from public.clickdesk_analyst_direct_evidence e join public.clickdesk_event_ratings r on r.ticket_id=e.ticket_id and r.source_hash=e.source_hash and r.analyst_id=e.analyst_id and r.team_id=e.team_id and r.original_label=e.original_label and r.sentiment=e.sentiment and r.rated_at=e.rated_at where e.ticket_id=p_ticket and e.source_hash=p_hash and e.analyst_id=x.analyst_id and e.original_label=x.original_label and e.historical_cycle and e.verified_until>now())))');
end $$;
