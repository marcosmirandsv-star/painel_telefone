-- Diagnóstico somente leitura. Não substituir volume humano por received.
with params as (select date '2026-11-01' as first_day,date '2026-11-30' as last_day),
latest_job as (
 select j.id,j.created_at,j.status from public.clickdesk_official_capture_jobs j cross join params p
 where j.period_start=p.first_day and j.period_end=p.last_day order by j.created_at desc limit 1
), roster as (
 select r.clickdesk_owner_id id,r.source_owner_name name,r.source_owner_key key
 from public.clickdesk_official_owner_registry r where r.active and r.source_scope='suporte_erp_fiscal' and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)
), history as (
 select t.task_key,t.job_id,t.completed_at,(t.payload#>>'{summary,received,value}')::int received
 from public.clickdesk_official_capture_tasks t join public.clickdesk_official_capture_jobs j on j.id=t.job_id cross join params p
 where j.period_start=p.first_day and j.period_end=p.last_day and t.status='complete'
 and t.payload#>>'{summary,received,value}' is not null and t.task_key like 'owner:%'
), last_success as (
 select distinct on(task_key) * from history order by task_key,completed_at desc
), published as (
 select m.source_owner_key,m.attendances,m.captured_at from public.clickdesk_official_period_metrics m cross join params p
 where m.period_start=p.first_day and m.period_end=p.last_day and m.source_scope='suporte_erp_fiscal' and m.attendance_basis='received'
)
select r.name,p.attendances as published_received,p.captured_at as published_at,
 h.received as latest_job_received,h.received-p.attendances as comparable_delta,
 s.received as last_success_received,s.completed_at as last_success_at,
 case when h.job_id is null then 'historical_only_not_comparable' else 'current_capture_available' end as evidence_status,
 j.id as capture_job,j.status as job_status
 from roster r cross join latest_job j left join published p on p.source_owner_key=r.key
 left join history h on h.task_key='owner:'||r.id and h.job_id=j.id
 left join last_success s on s.task_key='owner:'||r.id order by r.name;