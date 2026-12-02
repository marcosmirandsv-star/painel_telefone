-- Versioned RPC, homologation first. Existing worker is not switched automatically.
create function public.retry_clickdesk_capture_unit_v2(
 p_job_id uuid,p_key text,p_token uuid,p_http_status integer default null,p_retry_after_seconds integer default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare accepted integer; code text; retryable boolean; requested integer;
begin
 if p_http_status is not null and p_http_status not between 100 and 599 then raise exception 'invalid_http_status'; end if;
 if p_retry_after_seconds is not null and p_retry_after_seconds<0 then raise exception 'invalid_retry_after';end if;
 requested:=coalesce(p_retry_after_seconds,0);
 code:=case when p_http_status is null then 'source_transport_failure' else 'source_http_'||p_http_status::text end;
 retryable:=p_http_status is null or p_http_status in (408,425,429) or p_http_status between 500 and 599;
 -- Do not retry earlier than an explicit Retry-After beyond the supported bounded window.
 if retryable and requested>600 then retryable:=false;code:=code||'_retry_after_exceeds_window';end if;
 perform 1 from public.clickdesk_official_capture_jobs j where j.id=p_job_id and j.status='running' for update;
 if not found then return false;end if;
 update public.clickdesk_official_capture_tasks t
 set status=case when not retryable or t.attempts>=5 then 'failed' else 'pending' end,
 next_attempt_at=clock_timestamp()+make_interval(secs=>case when not retryable or t.attempts>=5 then 0 else greatest(30*power(2,t.attempts-1)::integer,requested) end),
 lease_token=null,lease_until=null,error_code=code
 where t.job_id=p_job_id and t.task_key=p_key and t.status='running'
 and t.lease_token=p_token and t.lease_until>clock_timestamp() and t.attempts between 1 and 5;
 get diagnostics accepted=row_count;
 return accepted=1;
end;$$;
revoke all on function public.retry_clickdesk_capture_unit_v2(uuid,text,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.retry_clickdesk_capture_unit_v2(uuid,text,uuid,integer,integer) to service_role;

