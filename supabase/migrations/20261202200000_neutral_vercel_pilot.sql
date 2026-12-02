CREATE TABLE public.clickdesk_neutral_vercel_pilot_runs(
 ticket_id text PRIMARY KEY CHECK(ticket_id='1088556'),
 status text NOT NULL CHECK(status IN ('running','done','stopped')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 error_code text,
 result jsonb,
 CHECK((status='running' AND finished_at IS NULL AND result IS NULL AND error_code IS NULL) OR (status='done' AND finished_at IS NOT NULL AND result IS NOT NULL AND jsonb_typeof(result)='object' AND (result->'exclusion_eligible') IS NOT DISTINCT FROM 'false'::jsonb AND error_code IS NULL) OR (status='stopped' AND finished_at IS NOT NULL AND error_code IS NOT NULL AND result IS NULL))
);
ALTER TABLE public.clickdesk_neutral_vercel_pilot_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.clickdesk_neutral_vercel_pilot_runs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.clickdesk_neutral_vercel_pilot_runs TO service_role;
CREATE FUNCTION public.admit_neutral_vercel_pilot_20261202() RETURNS boolean LANGUAGE plpgsql SET search_path TO '' AS $f$
BEGIN
 IF clock_timestamp()>='2026-12-10T00:00:00Z'::timestamptz THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 IF NOT EXISTS(SELECT 1 FROM vision360_batch_private.control WHERE singleton AND enabled) OR (SELECT count(*) FROM public.vision360_auto_six_requests WHERE status='done')<>6 OR EXISTS(SELECT 1 FROM vision360_batch_private.attempts WHERE status='processing') THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.clickdesk_neutral_reviews n JOIN public.clickdesk_event_ratings r USING(ticket_id) JOIN public.clickdesk_final_ticket_ledger l USING(ticket_id) JOIN public.clickdesk_qualitative_analyses a ON a.clickdesk_ticket_id=n.ticket_id WHERE n.ticket_id='1088556' AND n.status='needs_review' AND n.attempts=1 AND NOT n.exclusion_eligible AND n.lease_token IS NULL AND r.original_label='Neutro' AND r.sentiment='negative' AND n.source_hash=r.source_hash AND l.analyst_id=n.analyst_id AND r.analyst_id=n.analyst_id AND a.analyst_id=n.analyst_id AND l.rating_timestamp_warning=false AND a.analysis->'_source_coverage'->>'rating_hash'=r.source_hash AND a.analysis->'_source_coverage'->>'exact_rating_at'='2026-11-06T14:30:57.000Z' AND a.analysis->'_source_coverage'->>'exact_closed_at'='2026-11-06T14:30:39.000Z' AND NOT EXISTS(SELECT 1 FROM public.clickdesk_neutral_management_decisions d WHERE d.ticket_id=n.ticket_id)) THEN RETURN false; END IF;
 INSERT INTO public.clickdesk_neutral_vercel_pilot_runs(ticket_id,status) VALUES('1088556','running') ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $f$;
REVOKE ALL ON FUNCTION public.admit_neutral_vercel_pilot_20261202() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admit_neutral_vercel_pilot_20261202() TO service_role;
