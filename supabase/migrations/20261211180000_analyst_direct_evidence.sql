-- Independent, short-lived attestation for on-demand analysis. Never writes to
-- the consolidated ledger or changes operational metrics.
create table public.clickdesk_analyst_direct_evidence (
 ticket_id text not null,
 source_hash text not null,
 analyst_id uuid not null,
 team_id uuid not null,
 original_label text not null,
 sentiment text not null,
 rated_at timestamptz not null,
 source_version text not null,
 last_message_id text not null,
 last_public_at timestamptz not null,
 exact_rated_at timestamptz not null,
 closed_at timestamptz not null,
 verified_until timestamptz not null,
 primary key(ticket_id,source_hash)
);
alter table public.clickdesk_analyst_direct_evidence enable row level security;
revoke all on public.clickdesk_analyst_direct_evidence from public,anon,authenticated;
grant select,insert,update on public.clickdesk_analyst_direct_evidence to service_role;

-- Retain all existing reservation, retry, and automatic-queue protections.
do $$
declare definition text; original text := 'or not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=r.ticket_id and l.analyst_id=r.analyst_id and l.team_id=r.team_id and l.satisfaction_label=r.sentiment and not l.rating_timestamp_warning)';
begin
 select pg_get_functiondef('public.claim_analyst_reading(text,text,uuid,text)'::regprocedure) into definition;
 if position(original in definition)=0 then raise exception 'Unexpected analyst claim definition'; end if;
 definition:=replace(definition,original,'or (not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=r.ticket_id and l.analyst_id=r.analyst_id and l.team_id=r.team_id and l.satisfaction_label=r.sentiment and not l.rating_timestamp_warning) and (exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=r.ticket_id) or not exists(select 1 from public.clickdesk_analyst_direct_evidence e where e.ticket_id=r.ticket_id and e.source_hash=r.source_hash and e.analyst_id=r.analyst_id and e.team_id=r.team_id and e.original_label=r.original_label and e.sentiment=r.sentiment and e.rated_at=r.rated_at and e.verified_until>now())))');
 if position('x.attempt_count>=3' in definition)=0 or position('attempt_count=attempt_count+1' in definition)=0 then raise exception 'Unexpected retry definition'; end if;
 definition:=replace(definition,'x.attempt_count>=3','(x.attempt_count>=3 and x.updated_at>now()-interval ''24 hours'')');
 definition:=replace(definition,'attempt_count=attempt_count+1','attempt_count=case when attempt_count>=3 then 1 else attempt_count+1 end');
 execute definition;
end $$;

-- Reject a result when an authorship conflict appears during provider work.
do $$
declare definition text; anchor text := 'select * into x from public.clickdesk_analyst_readings where ticket_id=p_ticket and source_hash=p_hash for update;';
begin
 select pg_get_functiondef('public.finish_analyst_reading(text,text,uuid,text,jsonb,text)'::regprocedure) into definition;
 if position(anchor in definition)=0 then raise exception 'Unexpected analyst finish definition'; end if;
 execute replace(definition,anchor,anchor || ' if p_error is null and (exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=p_ticket) or exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket and (l.analyst_id is distinct from x.analyst_id or l.rating_timestamp_warning is distinct from false or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.team_id=l.team_id and r.sentiment=l.satisfaction_label)))) then return false; end if;');
end $$;
