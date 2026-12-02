CREATE OR REPLACE FUNCTION public.claim_vision360_exact_batch_20261202(p_ticket text, p_rating_hash text, p_exact_rated_at timestamp with time zone, p_closed_at timestamp with time zone, p_last_message_id text, p_last_public_at timestamp with time zone, p_ledger_version text)
 RETURNS SETOF clickdesk_360_work_queue
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c vision360_batch_private.cohort; ctl vision360_batch_private.control; w public.clickdesk_360_work_queue; successes integer; failures integer; used integer; token uuid; today date := (clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 -- Only the six remaining tickets of the original pilot, individually verified from ClickDesk.
 if p_ticket is null or p_ticket not in ('1095970','1096736','1097741','1098478','1098557','1098046') then return;end if;
 if p_rating_hash is null or p_exact_rated_at is null or p_closed_at is null or p_last_message_id is null or p_last_public_at is null or p_ledger_version is null then return;end if;
 if p_ticket='1095970' and (p_exact_rated_at<>'2026-11-16T19:00:30.000Z'::timestamptz or p_closed_at<>'2026-11-16T19:00:24.000Z'::timestamptz) then return;end if;
 if p_ticket='1096736' and (p_exact_rated_at<>'2026-11-16T19:20:59.000Z'::timestamptz or p_closed_at<>'2026-11-16T19:20:31.000Z'::timestamptz) then return;end if;
 if p_ticket='1097741' and (p_exact_rated_at<>'2026-11-17T16:33:43.000Z'::timestamptz or p_closed_at<>'2026-11-17T16:33:28.000Z'::timestamptz) then return;end if;
 if p_ticket='1098478' and (p_exact_rated_at<>'2026-11-18T12:25:08.000Z'::timestamptz or p_closed_at<>'2026-11-18T12:25:03.000Z'::timestamptz) then return;end if;
 if p_ticket='1098557' and (p_exact_rated_at<>'2026-11-18T13:15:53.000Z'::timestamptz or p_closed_at<>'2026-11-18T13:15:49.000Z'::timestamptz) then return;end if;
 if p_ticket='1098046' and (p_exact_rated_at<>'2026-11-18T21:01:56.000Z'::timestamptz or p_closed_at<>'2026-11-18T21:01:30.000Z'::timestamptz) then return;end if;
 if p_last_public_at>p_closed_at or p_closed_at>=p_exact_rated_at then return;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return; end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket;
 if not found or c.source_hash is distinct from p_rating_hash then return;end if;
 -- Existing expired leases are not modified by this pilot; active claims block it.
 if exists(select 1 from public.clickdesk_360_work_queue q join vision360_batch_private.cohort m using(ticket_id) where q.status='processing') or exists(select 1 from vision360_batch_private.attempts where status='processing') then return;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=today;
 if used>=ctl.daily_cap then return;end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.analyst_id<>c.analyst_id or w.team_id<>c.team_id or w.occurred_date<>c.occurred_date or w.satisfaction_label<>c.satisfaction_label or w.attempts>=3 or w.lease_token is not null or w.next_attempt_at>clock_timestamp() or w.status<>'pending' or w.attempts<>0 or (w.error_code is not null and w.error_code not in ('provider_timeout','provider_http_429','provider_http_500','provider_http_502','provider_http_503','provider_http_504','worker_lease_expired') and not (p_ticket='1098236' and w.status='failed' and w.attempts=1 and w.error_code='evidence_gap' and exists(select 1 from vision360_batch_private.dispositions d where d.lease_token in(select a.lease_token from vision360_batch_private.attempts a where a.ticket_id=p_ticket and a.attempt_no=1) and d.classification='terminal_inconclusive_no_ai'))) then return;end if;
 if exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket) or not exists(select 1 from public.chat_analysts where id=c.analyst_id and team_id=c.team_id and active) or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id and r.rated_at=c.rated_at) or not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=p_ticket and l.analyst_id=c.analyst_id and l.team_id=c.team_id and l.occurred_date=c.occurred_date and l.satisfaction_label=c.satisfaction_label and l.last_public_message_id=c.last_message_id and l.rating_timestamp_warning=false and l.last_public_message_id=p_last_message_id and l.last_public_at=p_last_public_at and l.evidence_version=p_ledger_version and date_trunc('minute',p_exact_rated_at)=date_trunc('minute',c.rated_at) and l.last_public_at<=p_closed_at and p_closed_at<p_exact_rated_at) then return;end if;
 token:=gen_random_uuid();
 insert into vision360_batch_private.attempts(lease_token,ticket_id,attempt_no,started_day,status) values(token,p_ticket,w.attempts+1,today,'processing');
 return query update public.clickdesk_360_work_queue q set status='processing',attempts=q.attempts+1,lease_token=token,lease_until=clock_timestamp()+interval '5 minutes',error_code=null,updated_at=clock_timestamp() where q.ticket_id=p_ticket and q.status=w.status and q.attempts=w.attempts and q.lease_token is null returning q.*;
end $function$
;
REVOKE ALL ON FUNCTION public.claim_vision360_exact_batch_20261202(text,text,timestamptz,timestamptz,text,timestamptz,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_vision360_exact_batch_20261202(text,text,timestamptz,timestamptz,text,timestamptz,text) TO service_role;
CREATE TABLE public.vision360_auto_six_requests (
 ticket_id text PRIMARY KEY CHECK(ticket_id IN ('1095970','1096736','1097741','1098478','1098557','1098046')),
 status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','done','stopped')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 worker_http_status integer CHECK(worker_http_status BETWEEN 100 AND 599),
 CHECK((status='running' AND finished_at IS NULL) OR (status<>'running' AND finished_at IS NOT NULL))
);
CREATE UNIQUE INDEX vision360_auto_six_single_running ON public.vision360_auto_six_requests ((1)) WHERE status='running';
ALTER TABLE public.vision360_auto_six_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vision360_auto_six_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON TABLE public.vision360_auto_six_requests TO service_role;
CREATE OR REPLACE FUNCTION public.admit_vision360_auto_six_20261202(p_ticket text) RETURNS boolean LANGUAGE plpgsql SET search_path TO '' AS $admit$
declare ctl vision360_batch_private.control; successes integer; failures integer; used integer;
begin
 if p_ticket is null or p_ticket not in ('1095970','1096736','1097741','1098478','1098557','1098046') or clock_timestamp() >= '2026-12-10T00:00:00Z'::timestamptz then return false;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return false;end if;
 if exists(select 1 from public.vision360_auto_six_requests where status<>'done' or ticket_id=p_ticket) or exists(select 1 from vision360_batch_private.attempts where status='processing') then return false;end if;
 select count(*) filter(where status='done'),count(*) filter(where status='failed') into successes,failures from vision360_batch_private.attempts a where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=a.lease_token and d.classification='terminal_inconclusive_no_ai');
 if failures>0 and failures*10>(successes+failures)*3 then return false;end if;
 select count(*) into used from vision360_batch_private.attempts where started_day=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
 if used>=ctl.daily_cap then return false;end if;
 if not exists(select 1 from public.clickdesk_360_work_queue w join vision360_batch_private.cohort c using(ticket_id) where w.ticket_id=p_ticket and w.status='pending' and w.attempts=0 and w.lease_token is null and w.next_attempt_at<=clock_timestamp() and w.analyst_id=c.analyst_id and w.team_id=c.team_id and w.occurred_date=c.occurred_date and w.satisfaction_label=c.satisfaction_label) or exists(select 1 from public.clickdesk_qualitative_analyses where clickdesk_ticket_id=p_ticket) then return false;end if;
 insert into public.vision360_auto_six_requests(ticket_id) values(p_ticket);
 return true;
end;
$admit$;
REVOKE ALL ON FUNCTION public.admit_vision360_auto_six_20261202(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admit_vision360_auto_six_20261202(text) TO service_role;
