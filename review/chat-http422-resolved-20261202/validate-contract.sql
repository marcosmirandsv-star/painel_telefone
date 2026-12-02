begin;
create temp table contract_validation(name text,result jsonb) on commit drop;
do $check$
declare actor record; manager_id uuid; manager_rows jsonb; own_rows jsonb; podium jsonb; expected record; total integer;
begin
 select id into manager_id from public.profiles where role::text='master' limit 1;
 if manager_id is null then raise exception 'manager_profile_missing';end if;
 perform set_config('request.jwt.claim.sub',manager_id::text,true);
 select jsonb_agg(to_jsonb(m) order by source_owner_key),count(*) into manager_rows,total from public.get_scoped_clickdesk_official_period_metrics('2026-11-01','2026-11-30') m;
 if total<>15 then raise exception 'manager_missing_analysts:%',total;end if;
 if exists(select 1 from jsonb_array_elements(manager_rows) m join public.clickdesk_official_period_metrics x on x.source_owner_key=m->>'source_owner_key' and x.period_start='2026-11-01' and x.period_end='2026-11-30' where (m->>'attendances')::int<>x.resolved) then raise exception 'manager_not_resolved';end if;
 insert into contract_validation values('manager',jsonb_build_object('rows',total,'resolved',(select sum((x->>'attendances')::int) from jsonb_array_elements(manager_rows) x)));
 for actor in select p.id,a.id analyst_id,a.team_id,a.name,r.source_owner_key from public.profiles p join public.chat_analysts a on a.id=p.chat_analyst_id and a.active join public.clickdesk_official_owner_registry r on r.source_owner_key=lower(regexp_replace(translate(trim(a.name),'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),'[^a-zA-Z0-9]+',' ','g')) and r.active and r.source_scope='suporte_erp_fiscal' where p.role::text in('analista','analyst')
 loop
  perform set_config('request.jwt.claim.sub',actor.id::text,true);
  select jsonb_agg(to_jsonb(m)) into own_rows from public.get_scoped_clickdesk_official_period_metrics('2026-11-01','2026-11-30') m;
  if jsonb_array_length(own_rows)<>1 or own_rows->0 is distinct from (select x from jsonb_array_elements(manager_rows) x where x->>'source_owner_key'=actor.source_owner_key) then raise exception 'self_manager_mismatch:%',actor.name;end if;
  podium:=public.get_clickdesk_self_official_podium_context('2026-11-01','2026-11-30');
  with members as(
   select a.id,m.resolved volume,m.positive_reviews positive,m.negative_reviews negative,
    (select count(*) from public.clickdesk_official_period_votes v join public.clickdesk_neutral_reviews n on n.ticket_id=v.ticket_id and n.source_hash=v.source_hash where v.period_start='2026-11-01' and v.period_end='2026-11-30' and v.source_owner_key=r.source_owner_key and v.original_label='Neutro' and v.sentiment='negative' and n.status='verified' and n.exclusion_eligible) excluded
   from public.chat_analysts a join public.clickdesk_official_owner_registry r on r.source_owner_key=lower(regexp_replace(translate(trim(a.name),'ÁÀÃÂÄáàãâäÉÈÊËéèêëÍÌÎÏíìîïÓÒÕÔÖóòõôöÚÙÛÜúùûüÇç','AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCc'),'[^a-zA-Z0-9]+',' ','g')) and r.active and r.source_scope='suporte_erp_fiscal'
   join public.clickdesk_official_period_metrics m on m.source_owner_key=r.source_owner_key and m.source_scope=r.source_scope and m.period_start='2026-11-01' and m.period_end='2026-11-30'
   where a.active and a.team_id=actor.team_id and r.clickdesk_owner_id not in(1,12,21,26,57,59,61,77) and m.resolved>0
  ),metrics as(select *,round(positive::numeric/nullif(positive+negative-excluded,0)*100,2) csat,round((positive+negative)::numeric/volume*100,2) review_pct from members),
  eligible as(select *,round(avg(volume) over(),2) average,count(*) over() total from metrics),
  ranked as(select *,row_number() over(order by (coalesce(csat,0)>=90 and review_pct>=25 and volume>=average) desc,coalesce(csat,0) desc,review_pct desc,volume desc,id)::int pos from eligible)
  select * into expected from ranked where id=actor.analyst_id;
  if (podium->>'position')::int is distinct from expected.pos or (podium->>'team_average_attendances')::numeric is distinct from expected.average or (podium->>'total_ranked')::int is distinct from expected.total then raise exception 'podium_mismatch:%',actor.name;end if;
  insert into contract_validation values(actor.name,jsonb_build_object('manager_equals_self',true,'volume',(own_rows->0->>'attendances')::int,'podium',podium));
 end loop;
end;$check$;
select * from contract_validation order by name;
rollback;
