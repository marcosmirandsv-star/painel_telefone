-- November CSAT neutrals only. A lease prevents duplicate Gemini work.
create or replace function public.claim_clickdesk_neutral_november(p_limit integer default 1)
returns setof public.clickdesk_neutral_reviews
language plpgsql security definer set search_path to '' as $$
begin
 return query with chosen as (
  select n.ticket_id from public.clickdesk_neutral_reviews n
  join public.clickdesk_event_ratings r using(ticket_id)
  where r.rated_at >= '2026-11-01 03:00:00+00'::timestamptz
    and r.rated_at < '2026-12-01 03:00:00+00'::timestamptz
    and r.original_label='Neutro' and r.sentiment='negative'
    and n.source_hash=r.source_hash and n.attempts<2
    and ((n.status='pending' and n.next_attempt_at<=now())
      or (n.status='processing' and n.lease_until<now()))
  order by n.attempts,n.next_attempt_at,n.ticket_id
  limit least(greatest(p_limit,1),1) for update of n skip locked
 ) update public.clickdesk_neutral_reviews n
 set status='processing',attempts=n.attempts+1,lease_token=gen_random_uuid(),
     lease_until=now()+interval '4 minutes'
 from chosen c where n.ticket_id=c.ticket_id returning n.*;
end $$;
revoke all on function public.claim_clickdesk_neutral_november(integer) from public,anon,authenticated;
grant execute on function public.claim_clickdesk_neutral_november(integer) to service_role;

create table if not exists public.clickdesk_neutral_management_decisions (
 id bigint generated always as identity primary key,
 ticket_id text not null references public.clickdesk_neutral_reviews(ticket_id),
 source_hash text not null,
 reviewer_id uuid not null references public.profiles(id),
 decision text not null check(decision in ('exclude_system','exclude_external','retain')),
 reason text not null check(char_length(reason) between 30 and 2000),
 previous_analysis jsonb not null,
 created_at timestamptz not null default now()
);
alter table public.clickdesk_neutral_management_decisions enable row level security;
revoke all on public.clickdesk_neutral_management_decisions from public,anon,authenticated;
grant select,insert on public.clickdesk_neutral_management_decisions to service_role;

create or replace function public.decide_clickdesk_neutral(
 p_ticket text,p_source_hash text,p_reviewer uuid,p_decision text,p_reason text
) returns boolean language plpgsql security definer set search_path to '' as $$
declare n public.clickdesk_neutral_reviews; r public.clickdesk_event_ratings; v_role text;
begin
 if p_decision not in ('exclude_system','exclude_external','retain')
    or char_length(trim(coalesce(p_reason,''))) not between 30 and 2000 then return false; end if;
 select lower(coalesce(role::text,'')) into v_role from public.profiles where id=p_reviewer;
 if v_role not in ('master','coordenadora','coordinator') then return false; end if;
 select * into n from public.clickdesk_neutral_reviews where ticket_id=p_ticket for update;
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if n.ticket_id is null or r.ticket_id is null or n.source_hash<>p_source_hash
    or r.source_hash<>p_source_hash or r.original_label<>'Neutro' or r.sentiment<>'negative'
    or r.rated_at < '2026-11-01 03:00:00+00'::timestamptz
    or r.rated_at >= '2026-12-01 03:00:00+00'::timestamptz
    or (n.status<>'needs_review' and not (n.status='verified' and n.cause in ('system','other_external') and not n.exclusion_eligible))
    or n.lease_token is not null
    or n.transcript_hash is null then return false; end if;
 insert into public.clickdesk_neutral_management_decisions(ticket_id,source_hash,reviewer_id,decision,reason,previous_analysis)
 values(p_ticket,p_source_hash,p_reviewer,p_decision,trim(p_reason),coalesce(n.analysis,'{}'::jsonb));
 update public.clickdesk_neutral_reviews
 set cause=case p_decision when 'exclude_system' then 'system' when 'exclude_external' then 'other_external' else 'inconclusive' end,
     status='verified',exclusion_eligible=p_decision<>'retain',reviewed_at=now(),
     analysis=coalesce(n.analysis,'{}'::jsonb)||jsonb_build_object('management_decision',p_decision,'management_reason',trim(p_reason),'management_reviewer',p_reviewer,'management_reviewed_at',now())
 where ticket_id=p_ticket;
 return true;
end $$;
revoke all on function public.decide_clickdesk_neutral(text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.decide_clickdesk_neutral(text,text,uuid,text,text) to service_role;
