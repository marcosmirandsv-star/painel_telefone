-- Resolved capture no longer runs legacy received/cohort reconciliation.
-- Keep historical jobs and investigations intact; the durable capture worker stays active.
select cron.alter_job(job_id:=jobid,active:=false)
from cron.job where jobname in ('clickdesk-capture-investigations','clickdesk-final-group-recheck') and active;
-- Rollback, only alongside restoring the legacy worker:
-- select cron.alter_job(job_id:=jobid,active:=true) from cron.job
-- where jobname in ('clickdesk-capture-investigations','clickdesk-final-group-recheck');
