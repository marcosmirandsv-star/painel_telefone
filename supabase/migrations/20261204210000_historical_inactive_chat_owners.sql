-- Keep previously active analysts in their historical periods when the ClickDesk source proves resolved work.
-- Current inactive status must not remove November 2026 or 01 December 2026 from team and podium.
CREATE OR REPLACE FUNCTION public.get_scoped_clickdesk_official_period_metrics(p_start date, p_end date)
 RETURNS TABLE(source_owner_name text, source_owner_key text, attendances integer, positive_reviews integer, negative_reviews integer, captured_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text;
  v_analyst_id uuid;
begin
  select lower(coalesce(p.role::text,'')),p.chat_analyst_id into v_role,v_analyst_id
  from public.profiles p where p.id=auth.uid();
  if v_role is null or v_role not in ('master','coordenadora','coordinator','analista','analyst') then
    raise exception 'Perfil sem acesso a indicadores do Chat';
  end if;
  if v_role in ('analista','analyst') and v_analyst_id is null then
    raise exception 'Vínculo de analista não encontrado';
  end if;
  -- Future days must never leak even when the client supplies a different range.
  if p_end > (now() at time zone 'America/Sao_Paulo')::date then return; end if;
  return query
    select m.source_owner_name,m.source_owner_key,case when m.period_start >= date '2026-11-01' then m.resolved else m.attendances end as attendances,
           m.positive_reviews,m.negative_reviews,m.captured_at
    from public.clickdesk_official_period_metrics m
    join public.clickdesk_official_owner_registry r
      on r.source_scope=m.source_scope and r.source_owner_key=m.source_owner_key and r.active
    join public.chat_analysts a on (a.active or (p_end <= date '2026-12-01' and m.resolved > 0))
      and lower(regexp_replace(translate(trim(a.name),
        'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç',
        'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),
        '[^a-zA-Z0-9]+',' ','g'))=m.source_owner_key
    where m.period_start=p_start and m.period_end=p_end
      and m.source_scope='suporte_erp_fiscal'
      and (m.period_start < date '2026-11-01' or m.attendance_basis in ('received','resolved'))
      and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)
      and (v_role in ('master','coordenadora','coordinator') or a.id=v_analyst_id);
end;
$function$


CREATE OR REPLACE FUNCTION public.get_clickdesk_official_ranking_v2(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with access_profile as (
 select p.chat_analyst_id,lower(p.role::text) in ('master','coordenadora','coordinator') as manager
 from public.profiles p where p.id=auth.uid()
 and lower(p.role::text) in ('master','coordenadora','coordinator','analyst','analista')
), roster as (
 select a.id analyst_id,a.team_id,a.name,r.source_owner_key
 from public.chat_analysts a join public.clickdesk_official_owner_registry r
 on r.active and r.source_scope='suporte_erp_fiscal'
 and r.source_owner_key=lower(regexp_replace(translate(trim(a.name),'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõöÚÙÛÜúùûüÇç','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),'[^a-zA-Z0-9]+',' ','g'))
 where (a.active or (p_end <= date '2026-12-01' and exists (select 1 from public.clickdesk_official_period_metrics historical where historical.source_scope='suporte_erp_fiscal' and historical.source_owner_key=r.source_owner_key and historical.period_start=p_start and historical.period_end=p_end and historical.resolved > 0))) and a.team_id is not null and r.clickdesk_owner_id not in(1,12,21,26,57,59,61,77)
), scoped as (
 select r.* from roster r cross join access_profile ap
 where ap.manager or r.team_id=(select a.team_id from roster a where a.analyst_id=ap.chat_analyst_id)
), captured as (
 select r.*,m.resolved attendances,m.positive_reviews,m.negative_reviews,m.captured_at,
 (select count(*) from public.clickdesk_official_period_votes v
 join public.clickdesk_neutral_reviews n on n.ticket_id=v.ticket_id and n.source_hash=v.source_hash
 where v.period_start=p_start and v.period_end=p_end and v.source_owner_key=r.source_owner_key
 and v.original_label='Neutro' and v.sentiment='negative' and n.status='verified' and n.exclusion_eligible) excluded_neutrals,
 exists(select 1 from public.chat_podium_exclusions e where e.analyst_id=r.analyst_id and e.team_id=r.team_id and e.year=extract(year from p_start) and e.month_number=extract(month from p_start)) excluded
 from scoped r join public.clickdesk_official_period_metrics m on m.source_owner_key=r.source_owner_key
 and m.source_scope='suporte_erp_fiscal' and m.period_start=p_start and m.period_end=p_end and m.attendance_basis in ('received','resolved')
), valid_teams as (
 select s.team_id from scoped s left join captured c on c.analyst_id=s.analyst_id
 group by s.team_id
 having count(*)=count(c.analyst_id) and count(*)=count(distinct s.analyst_id)
 and bool_and(c.attendances>=0 and c.positive_reviews>=0 and c.negative_reviews>=c.excluded_neutrals and c.excluded_neutrals>=0)
), base_metrics as (
 select c.*,round(100.0*c.positive_reviews/nullif(c.positive_reviews+c.negative_reviews-c.excluded_neutrals,0),2) csat,
 round(100.0*(c.positive_reviews+c.negative_reviews)/nullif(c.attendances,0),2) review_percentage
 from captured c join valid_teams v using(team_id)
), scoped_metrics as (
 select b.*,b.team_id::text scope_id from base_metrics b
 union all
 select b.*,'all' from base_metrics b cross join access_profile ap
 where ap.manager and (select count(*) from captured)=(select count(*) from scoped)
 and not exists(select 1 from scoped s where not exists(select 1 from valid_teams v where v.team_id=s.team_id))
), averages as (
 select scope_id,coalesce(round(avg(attendances) filter(where not excluded),2),0) avg_volume,
 count(*) filter(where not excluded)::int total_ranked,coalesce(sum(attendances) filter(where not excluded),0) total_volume,
 count(*) filter(where not excluded and attendances=0)::int zero_count,max(captured_at) captured_at
 from scoped_metrics group by scope_id
), flags as (
 select m.*,a.avg_volume,a.total_ranked,a.total_volume,a.zero_count,a.captured_at scope_capture,
 coalesce(m.csat>=90,false) csat_met,coalesce(m.review_percentage>=25,false) review_met,
 m.attendances>=a.avg_volume volume_met
 from scoped_metrics m join averages a using(scope_id)
), ranked as (
 select f.*,not excluded and csat_met and review_met and volume_met eligible,
 row_number() over(partition by scope_id order by excluded asc,(not excluded and csat_met and review_met and volume_met) desc,coalesce(csat,0) desc,coalesce(review_percentage,0) desc,attendances desc,source_owner_key,analyst_id)::int rank
 from flags f
)
select coalesce(jsonb_agg(jsonb_build_object(
 'scope_id',r.scope_id,'analyst_id',r.analyst_id,'team_id',r.team_id,
 'attendances',r.attendances,'positive_reviews',r.positive_reviews,'negative_reviews',r.negative_reviews,'excluded_neutrals',r.excluded_neutrals,
 'csat',r.csat,'review_percentage',r.review_percentage,'captured_at',r.captured_at,
 'team_average_attendances',r.avg_volume,'team_analysts_with_data',r.total_ranked,'total_ranked',r.total_ranked,
 'team_total_attendances',r.total_volume,'team_zero_count',r.zero_count,
 'position',case when not r.excluded then r.rank else null end,'eligible',r.eligible,'excluded',r.excluded,
 'criteria',jsonb_build_object('csat_min',90,'review_min',25,'volume_min',r.avg_volume,
 'csat_met',r.csat_met,'review_met',r.review_met,'volume_met',r.volume_met,
 'completed',r.csat_met::int+r.review_met::int+r.volume_met::int)
 ) order by r.scope_id,r.rank),'[]'::jsonb)
from ranked r cross join access_profile ap
where p_start>=date '2026-11-01' and p_start<=p_end
and p_end<=(now() at time zone 'America/Sao_Paulo')::date
and date_trunc('month',p_start)=date_trunc('month',p_end)
and (ap.manager or (r.analyst_id=ap.chat_analyst_id and r.scope_id=r.team_id::text));
$function$

