-- Forward-only scope; no historical data updates.
create or replace function public.decide_clickdesk_neutral(
 p_ticket text,p_source_hash text,p_reviewer uuid,p_decision text,p_reason text
) returns boolean language plpgsql security definer set search_path to '' as $$
declare n public.clickdesk_neutral_reviews; r public.clickdesk_event_ratings; v_role text;
begin
 if p_decision not in ('exclude_system','exclude_external','exclude_mixed','retain')
    or char_length(trim(coalesce(p_reason,''))) not between 30 and 2000 then return false; end if;
 select lower(coalesce(role::text,'')) into v_role from public.profiles where id=p_reviewer;
 if v_role not in ('master','coordenadora','coordinator') then return false; end if;
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if r.ticket_id is null or r.source_hash<>p_source_hash or r.original_label<>'Neutro' or r.sentiment<>'negative'
    or r.rated_at < '2026-12-01 03:00:00+00'::timestamptz
    or not exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.source_hash=r.source_hash and v.analyst_id=r.analyst_id and v.original_label='Neutro' and v.sentiment='negative' and v.period_start >= date '2026-12-01') then return false; end if;
 if p_decision='retain' then
  insert into public.clickdesk_neutral_reviews(ticket_id,analyst_id,source_hash)
  values(r.ticket_id,r.analyst_id,r.source_hash) on conflict(ticket_id) do nothing;
 end if;
 select * into n from public.clickdesk_neutral_reviews where ticket_id=p_ticket for update;
 if n.ticket_id is null or n.source_hash<>p_source_hash or n.analyst_id<>r.analyst_id
    or n.lease_token is not null or n.status not in ('pending','needs_review','verified','technical_failure')
    or (p_decision<>'retain' and (n.status not in ('needs_review','verified')
        or n.analysis is null or n.transcript_hash is null)) then return false; end if;
 insert into public.clickdesk_neutral_management_decisions(ticket_id,source_hash,reviewer_id,decision,reason,previous_analysis)
 values(p_ticket,p_source_hash,p_reviewer,p_decision,trim(p_reason),
        coalesce(n.analysis,'{}'::jsonb)||jsonb_build_object('previous_cause',n.cause,'previous_status',n.status,'previous_exclusion_eligible',n.exclusion_eligible));
 update public.clickdesk_neutral_reviews
 set cause=case p_decision when 'exclude_system' then 'system' when 'exclude_external' then 'other_external'
           when 'exclude_mixed' then 'other_external'
           else case when n.cause in ('human','mixed') then n.cause else 'inconclusive' end end,
     status='verified',exclusion_eligible=p_decision<>'retain',reviewed_at=now(),
     analysis=coalesce(n.analysis,'{}'::jsonb)||jsonb_build_object('management_decision',p_decision,'management_reason',trim(p_reason),'management_reviewer',p_reviewer,'management_reviewed_at',now())
 where ticket_id=p_ticket;
 return true;
end $$;
revoke all on function public.decide_clickdesk_neutral(text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.decide_clickdesk_neutral(text,text,uuid,text,text) to service_role;

create or replace function public.decide_clickdesk_neutral_manually(
 p_ticket text,p_source_hash text,p_reviewer uuid,p_decision text,p_reason text,p_transcript_hash text
) returns boolean language plpgsql security definer set search_path to '' as $$
declare n public.clickdesk_neutral_reviews; r public.clickdesk_event_ratings; v_role text;
begin
 if p_decision not in ('exclude_system','exclude_external','exclude_mixed')
    or char_length(trim(coalesce(p_reason,''))) not between 30 and 2000
    or p_transcript_hash !~ '^[a-f0-9]{64}$' then return false; end if;
 select lower(coalesce(role::text,'')) into v_role from public.profiles where id=p_reviewer;
 if v_role not in ('master','coordenadora','coordinator') then return false; end if;
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if r.ticket_id is null or r.source_hash<>p_source_hash or r.original_label<>'Neutro' or r.sentiment<>'negative'
    or r.rated_at < '2026-12-01 03:00:00+00'::timestamptz
    or not exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.source_hash=r.source_hash and v.analyst_id=r.analyst_id and v.original_label='Neutro' and v.sentiment='negative' and v.period_start >= date '2026-12-01') then return false; end if;
 select * into n from public.clickdesk_neutral_reviews where ticket_id=p_ticket for update;
 if n.ticket_id is null or n.source_hash<>p_source_hash or n.analyst_id<>r.analyst_id
    or n.status not in ('pending','technical_failure','needs_review') or n.lease_token is not null then return false; end if;
 insert into public.clickdesk_neutral_management_decisions(ticket_id,source_hash,reviewer_id,decision,reason,previous_analysis)
 values(p_ticket,p_source_hash,p_reviewer,p_decision,trim(p_reason),
        coalesce(n.analysis,'{}'::jsonb)||jsonb_build_object('previous_cause',n.cause,'previous_status',n.status,'previous_exclusion_eligible',n.exclusion_eligible));
 update public.clickdesk_neutral_reviews
 set cause=case p_decision when 'exclude_system' then 'system' else 'other_external' end,
     status='verified',exclusion_eligible=true,reviewed_at=now(),transcript_hash=p_transcript_hash,
     analysis=coalesce(n.analysis,'{}'::jsonb)||jsonb_build_object(
      'explanation',trim(p_reason),'management_decision',p_decision,'management_reason',trim(p_reason),
      'management_reviewer',p_reviewer,'management_reviewed_at',now(),'review_method','manual_management')
 where ticket_id=p_ticket;
 return true;
end $$;
revoke all on function public.decide_clickdesk_neutral_manually(text,text,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.decide_clickdesk_neutral_manually(text,text,uuid,text,text,text) to service_role;


create or replace function public.claim_clickdesk_neutral_audit(
 p_ticket text,p_source_hash text,p_transcript_hash text,p_prompt_version text,p_reviewer uuid,p_force boolean default false
) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r public.clickdesk_event_ratings; existing public.clickdesk_neutral_audit_reports; new_id bigint; token uuid;
begin
 if p_ticket !~ '^\d{1,20}$' or p_source_hash !~ '^[a-f0-9]{64}$'
    or p_transcript_hash !~ '^[a-f0-9]{64}$' or length(p_prompt_version) not between 3 and 100 then return jsonb_build_object('state','invalid'); end if;
 if not exists(select 1 from public.profiles where id=p_reviewer and lower(role::text) in ('master','coordenadora','coordinator')) then return jsonb_build_object('state','forbidden'); end if;
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if r.ticket_id is null or r.source_hash<>p_source_hash or r.original_label<>'Neutro' or r.sentiment<>'negative'
    or r.rated_at < '2026-12-01 03:00:00+00'::timestamptz
    or not exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.source_hash=r.source_hash and v.analyst_id=r.analyst_id and v.original_label='Neutro' and v.sentiment='negative' and v.period_start >= date '2026-12-01') then return jsonb_build_object('state','stale'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_ticket,614270));
 select * into existing from public.clickdesk_neutral_audit_reports where ticket_id=p_ticket and status='processing' order by id desc limit 1 for update;
 if existing.id is not null and existing.lease_until>now() then return jsonb_build_object('state','processing','id',existing.id); end if;
 if existing.id is not null then update public.clickdesk_neutral_audit_reports set status='failed',phase='expired',error_code='lease_expired',lease_token=null,lease_until=null,finished_at=now() where id=existing.id; end if;
 if not p_force then
  select * into existing from public.clickdesk_neutral_audit_reports where ticket_id=p_ticket and source_hash=p_source_hash
    and transcript_hash=p_transcript_hash and prompt_version=p_prompt_version and status='completed' order by id desc limit 1;
  if existing.id is not null then return jsonb_build_object('state','cached','id',existing.id); end if;
 end if;
 token:=gen_random_uuid();
 insert into public.clickdesk_neutral_audit_reports(ticket_id,source_hash,transcript_hash,prompt_version,status,phase,requested_by,lease_token,lease_until,supersedes_id)
 values(p_ticket,p_source_hash,p_transcript_hash,p_prompt_version,'processing','transcript_retrieved',p_reviewer,token,now()+interval '5 minutes',
   (select id from public.clickdesk_neutral_audit_reports where ticket_id=p_ticket order by id desc limit 1)) returning id into new_id;
 return jsonb_build_object('state','claimed','id',new_id,'token',token);
end $$;
revoke all on function public.claim_clickdesk_neutral_audit(text,text,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_clickdesk_neutral_audit(text,text,text,text,uuid,boolean) to service_role;

