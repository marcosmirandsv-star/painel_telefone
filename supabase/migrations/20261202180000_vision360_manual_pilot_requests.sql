-- Isolated administrative pilot audit. No change to existing queue, metrics or votes.
CREATE TABLE public.vision360_manual_pilot_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id text NOT NULL UNIQUE CHECK(ticket_id IN ('1088556','1096509')),
 requested_by uuid NOT NULL,
 status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','done','failed','not_pending','unconfirmed')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 finished_at timestamptz,
 worker_http_status integer CHECK(worker_http_status BETWEEN 100 AND 599),
 CHECK((status='running' AND finished_at IS NULL) OR (status<>'running' AND finished_at IS NOT NULL))
);
CREATE UNIQUE INDEX vision360_manual_pilot_single_running ON public.vision360_manual_pilot_requests ((1)) WHERE status='running';
ALTER TABLE public.vision360_manual_pilot_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.vision360_manual_pilot_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.vision360_manual_pilot_requests TO service_role;
