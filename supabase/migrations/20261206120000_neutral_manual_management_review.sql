-- An audited management decision can complete a pending neutral after a fresh source transcript check.
create or replace function public.decide_clickdesk_neutral_manually(
 p_ticket text,p_source_hash text,p_reviewer uuid,p_decision text,p_reason text,p_transcript_hash text
) returns boolean language plpgsql security definer set search_path to '' as $$
declare n public.clickdesk_neutral_reviews; r public.clickdesk_event_ratings; v_role text;
begin
 if p_decision not in ('exclude_system','exclude_external')
    or char_length(trim(coalesce(p_reason,''))) not between 30 and 2000
    or p_transcript_hash !~ '^[a-f0-9]{64}$' then return false; end if;
 select lower(coalesce(role::text,'')) into v_role from public.profiles where id=p_reviewer;
 if v_role not in ('master','coordenadora','coordinator') then return false; end if;
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if r.ticket_id is null or r.source_hash<>p_source_hash or r.original_label<>'Neutro' or r.sentiment<>'negative'
    or r.rated_at < '2026-11-01 03:00:00+00'::timestamptz
    or r.rated_at >= '2026-12-01 03:00:00+00'::timestamptz then return false; end if;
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

