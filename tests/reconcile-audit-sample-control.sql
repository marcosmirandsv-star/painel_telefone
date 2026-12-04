-- Run against an isolated installation of the one-ticket candidate.
-- No persistent rows or configuration changes: both scenarios roll back.
begin;
do $audit$
begin
 if (select count(*) from public.reconcile_audit_sample_runs)<>0 or
    (select enabled or reserved_requests<>0 from public.reconcile_audit_sample_control)
 then raise exception 'requires disabled empty isolated control'; end if;
 if public.admit_reconcile_audit_sample('1081635') is not null then raise exception 'disabled admission';end if;
 update public.reconcile_audit_sample_control set enabled=true,expires_at=clock_timestamp()+interval '10 minutes';
 if public.admit_reconcile_audit_sample('1081995') is not null then raise exception 'other ticket admitted';end if;
 if public.admit_reconcile_audit_sample('1081635') is null then raise exception 'pilot not admitted';end if;
 if public.admit_reconcile_audit_sample('1081635') is not null then raise exception 'duplicate admission';end if;
 if (select reserved_requests from public.reconcile_audit_sample_control)<>24 then raise exception 'budget not 24';end if;
 if not public.finish_reconcile_audit_sample('1081635','done','{}'::jsonb) then raise exception 'settlement failed';end if;
 if (select enabled from public.reconcile_audit_sample_control) then raise exception 'gate remained open';end if;
 if public.finish_reconcile_audit_sample('1081635','done','{}'::jsonb) then raise exception 'duplicate settlement';end if;
end $audit$;
rollback;

begin;
do $audit$
begin
 update public.reconcile_audit_sample_control set enabled=true,expires_at=clock_timestamp()+interval '10 minutes';
 if public.admit_reconcile_audit_sample('1081635') is null then raise exception 'admission failed';end if;
 update public.reconcile_audit_sample_runs set deadline_at=clock_timestamp()-interval '1 second' where ticket_id='1081635';
 if public.finish_reconcile_audit_sample('1081635','stopped','{"reason":"source_rate_limited"}'::jsonb)
 then raise exception 'expired 429 accepted';end if;
 if (select enabled from public.reconcile_audit_sample_control) then raise exception '429 gate remained open';end if;
 if (select result->>'reason' from public.reconcile_audit_sample_runs where ticket_id='1081635')<>'source_rate_limited'
 then raise exception '429 reason lost';end if;
 if public.admit_reconcile_audit_sample('1081635') is not null then raise exception '429 retried';end if;
end $audit$;
rollback;
