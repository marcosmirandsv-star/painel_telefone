do $migration$
declare d text; a text; old_guard text; old_count text; old_cap text;
begin
 d:=pg_get_functiondef('public.claim_analyst_reading(text,text,uuid,text)'::regprocedure);
 old_guard:=substring(d from ' if not exists\(select 1 from vision360_batch_private.control c where c.singleton and c.enabled and[\s\S]*?then return jsonb_build_object\(''status'',''blocked''\); end if;');
 if old_guard is null or position('clickdesk_analyst_reading_attempts' in old_guard)=0 then raise exception 'Unexpected analyst quota definition'; end if;
 d:=replace(d,old_guard, ' -- Analyst requests are independent of the experimental automatic daily cap.'||chr(10)||' if exists(select 1 from public.clickdesk_analyst_readings ar where ar.analyst_id=p_analyst and ar.status=''processing'' and ar.lease_until>now()) then return jsonb_build_object(''status'',''processing''); end if;');
 execute d;
 a:=pg_get_functiondef('public.next_vision360_automatic_candidate(text)'::regprocedure);
 old_count:='((select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone ''America/Sao_Paulo'')::date) + (select count(*) from public.clickdesk_analyst_reading_attempts ar where (ar.started_at at time zone ''America/Sao_Paulo'')::date=(now() at time zone ''America/Sao_Paulo'')::date))';
 old_cap:='least(c.daily_cap,case when exists(select 1 from vision360_batch_private.recovery_dispatch d where d.singleton and d.enabled and d.expires_at>now()) then 50 else 20 end)';
 if position(old_count in a)=0 or position('greatest(0,'||old_cap||'-2)' in a)=0 then raise exception 'Unexpected automatic quota definition'; end if;
 a:=replace(replace(a,old_count,'(select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone ''America/Sao_Paulo'')::date)'),'greatest(0,'||old_cap||'-2)',old_cap);
 execute a;
end $migration$;
