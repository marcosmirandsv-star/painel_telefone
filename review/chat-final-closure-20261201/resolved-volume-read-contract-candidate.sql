-- CANDIDATO PARA REVISÃO: NÃO EXECUTAR AUTOMATICAMENTE.
-- Projeção dos resolvidos oficiais desde 01/11/2026; preserva outubro e registros de origem.
-- Não prova autoria individual de encerramento. Validar homologação, permissões, interface e reconciliação antes de produção.
begin;

CREATE OR REPLACE FUNCTION public.get_clickdesk_self_official_podium_context(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with own as (
  select public.current_user_chat_analyst_id() as analyst_id
),
own_profile as (
  select ca.id as analyst_id, ca.team_id
  from public.chat_analysts ca
  join own on own.analyst_id = ca.id
),
team_members as (
 select ca.id, r.source_owner_key from public.chat_analysts ca
 join own_profile op on op.team_id=ca.team_id
 join public.clickdesk_official_owner_registry r on r.active and r.source_scope='suporte_erp_fiscal'
 and r.source_owner_key=lower(regexp_replace(translate(trim(ca.name),'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),'[^a-zA-Z0-9]+',' ','g'))
 where ca.active and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)
),
team_rows as (
 select tm.id analyst_id,case when m.period_start >= date '2026-11-01' then m.resolved else m.attendances end as attendances,m.positive_reviews,m.negative_reviews,
 (select count(*) from public.clickdesk_official_period_votes v
 join public.clickdesk_neutral_reviews n on n.ticket_id=v.ticket_id and n.source_hash=v.source_hash
 where v.period_start=p_start and v.period_end=p_end and v.source_owner_key=tm.source_owner_key
 and v.original_label='Neutro' and v.sentiment='negative' and n.status='verified' and n.exclusion_eligible) excluded_neutrals
 from team_members tm join public.clickdesk_official_period_metrics m on m.source_owner_key=tm.source_owner_key
 and m.source_scope='suporte_erp_fiscal' and m.period_start=p_start and m.period_end=p_end and m.attendance_basis='received'
 where (case when m.period_start >= date '2026-11-01' then m.resolved else m.attendances end)>0
),
metrics as (
  select
    analyst_id,
    attendances,
    positive_reviews,
    negative_reviews,
    (positive_reviews + negative_reviews)::int as reviews,
    case
      when positive_reviews + negative_reviews - excluded_neutrals > 0
        then round((positive_reviews::numeric / (positive_reviews + negative_reviews - excluded_neutrals)) * 100, 2)
      else null
    end as csat,
    case
      when attendances > 0
        then round(((positive_reviews + negative_reviews)::numeric / attendances) * 100, 2)
      else null
    end as review_percentage
  from team_rows
),
team_context as (
  select
    count(*)::int as analysts_with_data,
    coalesce(round(avg(attendances)::numeric, 2), 0) as average_attendances
  from metrics
),
ranked as (
  select
    m.*,
    tc.average_attendances,
    (
      coalesce(m.csat,0) >= 90
      and coalesce(m.review_percentage,0) >= 25
      and m.attendances >= tc.average_attendances
    ) as eligible,
    row_number() over (
      order by
        (
          coalesce(m.csat,0) >= 90
          and coalesce(m.review_percentage,0) >= 25
          and m.attendances >= tc.average_attendances
        ) desc,
        coalesce(m.csat,0) desc,
        coalesce(m.review_percentage,0) desc,
        m.attendances desc,
        m.analyst_id
    )::int as position
  from metrics m
  cross join team_context tc
),
self_row as (
  select r.*
  from ranked r
  join own on own.analyst_id = r.analyst_id
)
select jsonb_build_object(
  'team_average_attendances', tc.average_attendances,
  'team_analysts_with_data', tc.analysts_with_data,
  'position', sr.position,
  'total_ranked', tc.analysts_with_data,
  'eligible', coalesce(sr.eligible,false),
  'criteria', jsonb_build_object(
    'csat_min', 90,
    'review_min', 25,
    'volume_min', tc.average_attendances,
    'csat_met', coalesce(sr.csat,0) >= 90,
    'review_met', coalesce(sr.review_percentage,0) >= 25,
    'volume_met', coalesce(sr.attendances,0) >= tc.average_attendances,
    'completed',
      (case when coalesce(sr.csat,0) >= 90 then 1 else 0 end) +
      (case when coalesce(sr.review_percentage,0) >= 25 then 1 else 0 end) +
      (case when coalesce(sr.attendances,0) >= tc.average_attendances then 1 else 0 end)
  )
)
from team_context tc
left join self_row sr on true
where public.current_user_chat_analyst_id() is not null and p_start<=p_end
and date_trunc('month',p_start)=date_trunc('month',p_end)
and not exists(select 1 from team_members tm where not exists(
 select 1 from public.clickdesk_official_period_metrics m where m.period_start=p_start and m.period_end=p_end
 and m.source_owner_key=tm.source_owner_key and m.source_scope='suporte_erp_fiscal' and m.attendance_basis='received'))
$function$;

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
    join public.chat_analysts a on a.active
      and lower(regexp_replace(translate(trim(a.name),
        'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç',
        'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),
        '[^a-zA-Z0-9]+',' ','g'))=m.source_owner_key
    where m.period_start=p_start and m.period_end=p_end
      and m.source_scope='suporte_erp_fiscal'
      and (m.period_start < date '2026-11-01' or m.attendance_basis='received')
      and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)
      and (v_role in ('master','coordenadora','coordinator') or a.id=v_analyst_id);
end;
$function$;

commit;

-- Rollback (executar separadamente após validação):
-- CREATE OR REPLACE FUNCTION public.get_clickdesk_self_official_podium_context(p_start date, p_end date)
--  RETURNS jsonb
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- with own as (
--   select public.current_user_chat_analyst_id() as analyst_id
-- ),
-- own_profile as (
--   select ca.id as analyst_id, ca.team_id
--   from public.chat_analysts ca
--   join own on own.analyst_id = ca.id
-- ),
-- team_members as (
--  select ca.id, r.source_owner_key from public.chat_analysts ca
--  join own_profile op on op.team_id=ca.team_id
--  join public.clickdesk_official_owner_registry r on r.active and r.source_scope='suporte_erp_fiscal'
--  and r.source_owner_key=lower(regexp_replace(translate(trim(ca.name),'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),'[^a-zA-Z0-9]+',' ','g'))
--  where ca.active and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)
-- ),
-- team_rows as (
--  select tm.id analyst_id,m.attendances,m.positive_reviews,m.negative_reviews,
--  (select count(*) from public.clickdesk_official_period_votes v
--  join public.clickdesk_neutral_reviews n on n.ticket_id=v.ticket_id and n.source_hash=v.source_hash
--  where v.period_start=p_start and v.period_end=p_end and v.source_owner_key=tm.source_owner_key
--  and v.original_label='Neutro' and v.sentiment='negative' and n.status='verified' and n.exclusion_eligible) excluded_neutrals
--  from team_members tm join public.clickdesk_official_period_metrics m on m.source_owner_key=tm.source_owner_key
--  and m.source_scope='suporte_erp_fiscal' and m.period_start=p_start and m.period_end=p_end and m.attendance_basis='received'
--  where m.attendances>0
-- ),
-- metrics as (
--   select
--     analyst_id,
--     attendances,
--     positive_reviews,
--     negative_reviews,
--     (positive_reviews + negative_reviews)::int as reviews,
--     case
--       when positive_reviews + negative_reviews - excluded_neutrals > 0
--         then round((positive_reviews::numeric / (positive_reviews + negative_reviews - excluded_neutrals)) * 100, 2)
--       else null
--     end as csat,
--     case
--       when attendances > 0
--         then round(((positive_reviews + negative_reviews)::numeric / attendances) * 100, 2)
--       else null
--     end as review_percentage
--   from team_rows
-- ),
-- team_context as (
--   select
--     count(*)::int as analysts_with_data,
--     coalesce(round(avg(attendances)::numeric, 2), 0) as average_attendances
--   from metrics
-- ),
-- ranked as (
--   select
--     m.*,
--     tc.average_attendances,
--     (
--       coalesce(m.csat,0) >= 90
--       and coalesce(m.review_percentage,0) >= 25
--       and m.attendances >= tc.average_attendances
--     ) as eligible,
--     row_number() over (
--       order by
--         (
--           coalesce(m.csat,0) >= 90
--           and coalesce(m.review_percentage,0) >= 25
--           and m.attendances >= tc.average_attendances
--         ) desc,
--         coalesce(m.csat,0) desc,
--         coalesce(m.review_percentage,0) desc,
--         m.attendances desc,
--         m.analyst_id
--     )::int as position
--   from metrics m
--   cross join team_context tc
-- ),
-- self_row as (
--   select r.*
--   from ranked r
--   join own on own.analyst_id = r.analyst_id
-- )
-- select jsonb_build_object(
--   'team_average_attendances', tc.average_attendances,
--   'team_analysts_with_data', tc.analysts_with_data,
--   'position', sr.position,
--   'total_ranked', tc.analysts_with_data,
--   'eligible', coalesce(sr.eligible,false),
--   'criteria', jsonb_build_object(
--     'csat_min', 90,
--     'review_min', 25,
--     'volume_min', tc.average_attendances,
--     'csat_met', coalesce(sr.csat,0) >= 90,
--     'review_met', coalesce(sr.review_percentage,0) >= 25,
--     'volume_met', coalesce(sr.attendances,0) >= tc.average_attendances,
--     'completed',
--       (case when coalesce(sr.csat,0) >= 90 then 1 else 0 end) +
--       (case when coalesce(sr.review_percentage,0) >= 25 then 1 else 0 end) +
--       (case when coalesce(sr.attendances,0) >= tc.average_attendances then 1 else 0 end)
--   )
-- )
-- from team_context tc
-- left join self_row sr on true
-- where public.current_user_chat_analyst_id() is not null and p_start<=p_end
-- and date_trunc('month',p_start)=date_trunc('month',p_end)
-- and not exists(select 1 from team_members tm where not exists(
--  select 1 from public.clickdesk_official_period_metrics m where m.period_start=p_start and m.period_end=p_end
--  and m.source_owner_key=tm.source_owner_key and m.source_scope='suporte_erp_fiscal' and m.attendance_basis='received'))
-- $function$;
-- 
-- CREATE OR REPLACE FUNCTION public.get_scoped_clickdesk_official_period_metrics(p_start date, p_end date)
--  RETURNS TABLE(source_owner_name text, source_owner_key text, attendances integer, positive_reviews integer, negative_reviews integer, captured_at timestamp with time zone)
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- declare
--   v_role text;
--   v_analyst_id uuid;
-- begin
--   select lower(coalesce(p.role::text,'')),p.chat_analyst_id into v_role,v_analyst_id
--   from public.profiles p where p.id=auth.uid();
--   if v_role is null or v_role not in ('master','coordenadora','coordinator','analista','analyst') then
--     raise exception 'Perfil sem acesso a indicadores do Chat';
--   end if;
--   if v_role in ('analista','analyst') and v_analyst_id is null then
--     raise exception 'Vínculo de analista não encontrado';
--   end if;
--   -- Future days must never leak even when the client supplies a different range.
--   if p_end > (now() at time zone 'America/Sao_Paulo')::date then return; end if;
--   return query
--     select m.source_owner_name,m.source_owner_key,m.attendances,
--            m.positive_reviews,m.negative_reviews,m.captured_at
--     from public.clickdesk_official_period_metrics m
--     join public.clickdesk_official_owner_registry r
--       on r.source_scope=m.source_scope and r.source_owner_key=m.source_owner_key and r.active
--     join public.chat_analysts a on a.active
--       and lower(regexp_replace(translate(trim(a.name),
--         'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç',
--         'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),
--         '[^a-zA-Z0-9]+',' ','g'))=m.source_owner_key
--     where m.period_start=p_start and m.period_end=p_end
--       and m.source_scope='suporte_erp_fiscal'
--       and (m.period_start < date '2026-11-01' or m.attendance_basis='received')
--       and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)
--       and (v_role in ('master','coordenadora','coordinator') or a.id=v_analyst_id);
-- end;
-- $function$;
