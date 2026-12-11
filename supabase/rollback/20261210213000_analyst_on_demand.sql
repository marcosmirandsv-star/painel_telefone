-- Roll back only after deploying the prior application. Reading records remain
-- intact; they are not exposed to authenticated clients.
do $$
declare definition text; old_count text := '(select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone ''America/Sao_Paulo'')::date)'; old_cap text := 'least(c.daily_cap,case when exists(select 1 from vision360_batch_private.recovery_dispatch d where d.singleton and d.enabled and d.expires_at>now()) then 50 else 20 end)';
 combined text; guard text := ' and not exists(select 1 from public.clickdesk_analyst_readings ar where ar.ticket_id=q.ticket_id and ar.status=''processing'' and ar.lease_until>now())';
begin
 combined:='(' || old_count || ' + (select count(*) from public.clickdesk_analyst_reading_attempts ar where (ar.started_at at time zone ''America/Sao_Paulo'')::date=(now() at time zone ''America/Sao_Paulo'')::date))';
 select pg_get_functiondef('public.next_vision360_automatic_candidate(text)'::regprocedure) into definition;
 if position(combined in definition)=0 or position(guard in definition)=0 or position('greatest(0,' || old_cap || '-2)' in definition)=0 then raise exception 'Unexpected candidate definition; rollback stopped'; end if;
 execute replace(replace(replace(definition,combined,old_count),guard,''),'greatest(0,' || old_cap || '-2)',old_cap);
end $$;
drop function if exists public.claim_analyst_reading(text,text,uuid,text);
drop function if exists public.finish_analyst_reading(text,text,uuid,text,jsonb,text);
