-- Applied in production 2026-11-29. Keep the November month and its last day
-- synchronized during the first three days of December for monthly closing.
-- The date guard ensures this job becomes a no-op after 2026-12-03.
select cron.schedule('clickdesk-november-2026-close','0 8 1-3 12 *',$job$
select net.http_post(url:='https://qmetbydkepfdgfqkdkai.supabase.co/functions/v1/clickdesk-official-metrics-sync',headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='clickdesk_cron_token' limit 1),'Content-Type','application/json'),body:=jsonb_build_object('start','2026-11-30','end','2026-11-30'),timeout_milliseconds:=180000) where (now() at time zone 'America/Sao_Paulo')::date between date '2026-12-01' and date '2026-12-03';
select net.http_post(url:='https://qmetbydkepfdgfqkdkai.supabase.co/functions/v1/clickdesk-official-metrics-sync',headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='clickdesk_cron_token' limit 1),'Content-Type','application/json'),body:=jsonb_build_object('start','2026-11-01','end','2026-11-30'),timeout_milliseconds:=180000) where (now() at time zone 'America/Sao_Paulo')::date between date '2026-12-01' and date '2026-12-03';
$job$);
