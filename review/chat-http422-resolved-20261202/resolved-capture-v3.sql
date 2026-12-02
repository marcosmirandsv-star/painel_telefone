CREATE OR REPLACE FUNCTION public.enqueue_clickdesk_resolved_capture_v3(p_start date, p_end date, p_owners integer[])
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare existing_id uuid; created_id uuid; owner_id integer; department integer; base_query text; owner_query text;
begin
 if p_start is null or p_end is null or p_start<date '2026-11-01' or p_start>p_end
 or date_trunc('month',p_start)<>date_trunc('month',p_end)
 or p_end>(clock_timestamp() at time zone 'America/Sao_Paulo')::date
 or coalesce(cardinality(p_owners),0)=0
 or exists(select 1 from unnest(p_owners) x where x is null or x<=0)
 or cardinality(p_owners)<>(select count(distinct x) from unnest(p_owners) x)
 then raise exception 'invalid_capture_plan';end if;
 if exists(select 1 from unnest(p_owners) x where not exists(
  select 1 from public.clickdesk_official_owner_registry r
  where r.clickdesk_owner_id=x and r.active and r.source_scope='suporte_erp_fiscal'
  and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77)))
 or cardinality(p_owners)<>(select count(*) from public.clickdesk_official_owner_registry r
 where r.active and r.source_scope='suporte_erp_fiscal'
 and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77))
 then raise exception 'capture_roster_changed';end if;
 -- Serialize only enqueue for this period. No network request is made under this lock.
 perform pg_advisory_xact_lock(hashtextextended('clickdesk_capture:'||p_start::text||':'||p_end::text,0));

 update public.clickdesk_official_capture_jobs j set status='failed' where j.period_start=p_start and j.period_end=p_end and j.status in ('pending','running') and j.started_at<clock_timestamp()-interval '30 minutes';
 select j.id into existing_id from public.clickdesk_official_capture_jobs j
 where j.period_start=p_start and j.period_end=p_end and j.status in ('pending','running','publishing');
 if found then return existing_id;end if;
 insert into public.clickdesk_official_capture_jobs(period_start,period_end,owners)
 values(p_start,p_end,p_owners) returning id into created_id;
 base_query:='from='||p_start::text||'&to='||p_end::text;
 insert into public.clickdesk_official_capture_tasks(job_id,task_key,path)
 values(created_id,'group','/support/reports/agents?'||base_query||'&department_ids%5B%5D=3&department_ids%5B%5D=12');
 foreach department in array array[3,12] loop
  insert into public.clickdesk_official_capture_tasks(job_id,task_key,path)
  values(created_id,'ratings:'||department::text||':1','/support/reports/ratings?'||base_query||'&department_id='||department::text||'&per_page=100&page=1');
 end loop;
 return created_id;
end $function$;

CREATE OR REPLACE FUNCTION public.finalize_clickdesk_resolved_capture_v3(p_job_id uuid, p_rows jsonb, p_votes jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare job record; source_owner record; metric jsonb; owner_payload jsonb; group_payload jsonb;
 department integer; first_page jsonb; expected_pages integer; expected_total integer; actual_pages integer; actual_total bigint;
begin
 select * into job from public.clickdesk_official_capture_jobs j where j.id=p_job_id for update;
 if not found then raise exception 'capture_job_missing';end if;
 if job.status='published' then return true;end if;
 if job.status<>'running' then return false;end if;
 if job.started_at is null or job.started_at<clock_timestamp()-interval '30 minutes' then
  update public.clickdesk_official_capture_jobs j set status='failed' where j.id=p_job_id;return false;end if;
 if exists(select 1 from public.clickdesk_official_capture_tasks t where t.job_id=p_job_id and t.status<>'complete')
 then return false;end if;
 if (select count(*) from public.clickdesk_official_owner_registry r where r.active
 and r.source_scope='suporte_erp_fiscal' and r.clickdesk_owner_id not in (1,12,21,26,57,59,61,77))<>cardinality(job.owners)
 or exists(select 1 from unnest(job.owners) x where not exists(
 select 1 from public.clickdesk_official_owner_registry r where r.active and r.source_scope='suporte_erp_fiscal'
 and r.clickdesk_owner_id=x and x not in (1,12,21,26,57,59,61,77)))
 then raise exception 'capture_roster_changed';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(p_votes) is distinct from 'array'
 or jsonb_array_length(p_rows)<>cardinality(job.owners) then raise exception 'invalid_capture_output';end if;
 select t.payload into group_payload from public.clickdesk_official_capture_tasks t where t.job_id=p_job_id and t.task_key='group';
 if group_payload is null or jsonb_typeof(group_payload->'agents') is distinct from 'array' or exists(select 1 from public.clickdesk_official_capture_tasks t where t.job_id=p_job_id and t.task_key='group' and t.path like '%owner_ids%') then raise exception 'capture_group_missing';end if;
 foreach department in array array[3,12] loop
  select t.payload into first_page from public.clickdesk_official_capture_tasks t where t.job_id=p_job_id and t.task_key='ratings:'||department::text||':1';
  if first_page is null then raise exception 'capture_page_missing';end if;
  expected_pages:=(first_page->>'last_page')::integer;expected_total:=(first_page->>'total')::integer;
  select count(*),coalesce(sum(jsonb_array_length(t.payload->'data')),0) into actual_pages,actual_total
  from public.clickdesk_official_capture_tasks t where t.job_id=p_job_id and t.task_key like 'ratings:'||department::text||':%';
  if actual_pages<>expected_pages or actual_total<>expected_total
  or exists(select 1 from public.clickdesk_official_capture_tasks t where t.job_id=p_job_id
   and t.task_key like 'ratings:'||department::text||':%' and
   ((t.payload->>'last_page')::integer<>expected_pages or (t.payload->>'total')::integer<>expected_total))
  then raise exception 'capture_ratings_incomplete';end if;
 end loop;
 for source_owner in select r.* from public.clickdesk_official_owner_registry r where r.clickdesk_owner_id=any(job.owners) loop
  if (select count(*) from jsonb_array_elements(p_rows) x where x->>'source_owner_key'=source_owner.source_owner_key)<>1
  then raise exception 'capture_owner_output_missing';end if;
  select x into metric from jsonb_array_elements(p_rows) x where x->>'source_owner_key'=source_owner.source_owner_key;
  select x into owner_payload from jsonb_array_elements(group_payload->'agents') x where (x->>'id')::integer=source_owner.clickdesk_owner_id;
  if (metric->>'attendances')::integer is distinct from coalesce((owner_payload->>'resolved')::integer,0)
 or (metric->>'resolved')::integer is distinct from coalesce((owner_payload->>'resolved')::integer,0)
 or (metric->>'positive_reviews')::integer+(metric->>'negative_reviews')::integer is distinct from coalesce((owner_payload->>'csat_total')::integer,0)
  or metric->>'attendance_basis' is distinct from 'resolved'
  or metric->>'source_scope' is distinct from 'suporte_erp_fiscal'
  or (metric->>'period_start')::date is distinct from job.period_start
  or (metric->>'period_end')::date is distinct from job.period_end
  then raise exception 'capture_output_not_reconciled';end if;
 end loop;
 if (select count(*) from jsonb_array_elements(group_payload->'agents'))<>(select count(distinct x->>'id') from jsonb_array_elements(group_payload->'agents') x) then raise exception 'duplicate_source_owner';end if;
 if coalesce((group_payload#>>'{unowned,resolved}')::integer,0)+(select coalesce(sum((x->>'resolved')::integer),0) from jsonb_array_elements(group_payload->'agents') x)
 is distinct from (group_payload#>>'{summary,resolved}')::integer then raise exception 'resolved_source_total_not_reconciled';end if;
 update public.clickdesk_official_capture_jobs j set status='publishing' where j.id=p_job_id;
 if public.publish_clickdesk_official_capture(p_rows,p_votes) is distinct from true then raise exception 'capture_publish_failed';end if;
 update public.clickdesk_official_capture_jobs j set status='published',published_at=clock_timestamp() where j.id=p_job_id;
 return true;
end $function$;

revoke all on function public.enqueue_clickdesk_resolved_capture_v3(date,date,integer[]) from public,anon,authenticated;
grant execute on function public.enqueue_clickdesk_resolved_capture_v3(date,date,integer[]) to service_role;
revoke all on function public.finalize_clickdesk_resolved_capture_v3(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.finalize_clickdesk_resolved_capture_v3(uuid,jsonb,jsonb) to service_role;

