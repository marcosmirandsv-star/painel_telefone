-- Analyst-requested readings are isolated from management decisions and the
-- automatic queue. Rows are retained to enforce idempotency and track usage.
create table if not exists public.clickdesk_analyst_readings (
  ticket_id text not null,
  source_hash text not null,
  analyst_id uuid not null,
  original_label text not null,
  transcript_hash text not null,
  status text not null check (status in ('processing','completed','failed')),
  lease_token uuid,
  lease_until timestamptz,
  result jsonb,
  attempt_count integer not null default 1 check (attempt_count between 1 and 3),
  error_code text,
  retry_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(ticket_id,source_hash)
);
alter table public.clickdesk_analyst_readings enable row level security;
revoke all on public.clickdesk_analyst_readings from public, anon, authenticated;
grant select,insert,update on public.clickdesk_analyst_readings to service_role;

create table if not exists public.clickdesk_analyst_reading_attempts (
  lease_token uuid primary key,
  ticket_id text not null,
  source_hash text not null,
  started_at timestamptz not null default now(),
  foreign key(ticket_id,source_hash) references public.clickdesk_analyst_readings(ticket_id,source_hash)
);
alter table public.clickdesk_analyst_reading_attempts enable row level security;
revoke all on public.clickdesk_analyst_reading_attempts from public, anon, authenticated;
grant select,insert on public.clickdesk_analyst_reading_attempts to service_role;

create or replace function public.claim_analyst_reading(p_ticket text,p_hash text,p_analyst uuid,p_transcript_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.clickdesk_event_ratings; x public.clickdesk_analyst_readings; token uuid;
begin
 if p_ticket !~ '^\d{1,20}$' or p_hash !~ '^[a-f0-9]{64}$' or p_transcript_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status','blocked'); end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if r.ticket_id is null or r.source_hash<>p_hash or r.analyst_id<>p_analyst or r.original_label not in ('Péssimo','Ruim','Neutro','Bom','Ótimo')
 or not exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.analyst_id=r.analyst_id and v.source_hash=r.source_hash and v.original_label=r.original_label and v.rated_at=r.rated_at)
 or not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=r.ticket_id and l.analyst_id=r.analyst_id and l.team_id=r.team_id and l.satisfaction_label=r.sentiment and not l.rating_timestamp_warning)
 or exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=r.ticket_id) then return jsonb_build_object('status','blocked'); end if;
 select * into x from public.clickdesk_analyst_readings where ticket_id=p_ticket and source_hash=p_hash for update;
 if x.status='completed' then return jsonb_build_object('status','available','analysis',x.result); end if;
 if x.status='processing' and x.lease_until>now() then return jsonb_build_object('status','processing'); end if;
 -- Only explicit transient HTTP failures can be retried, after a cooldown and
 -- with the identical transcript. An expired lease has an ambiguous outcome.
 if x.ticket_id is not null then
   if x.status<>'failed' or x.error_code is null or x.retry_after is null or x.error_code not in ('provider_http_429','provider_http_500','provider_http_502','provider_http_503','provider_http_504','professional_provider_http_429','professional_provider_http_500','professional_provider_http_502','professional_provider_http_503','professional_provider_http_504') or x.attempt_count>=3 or x.transcript_hash<>p_transcript_hash then return jsonb_build_object('status','blocked'); end if;
   if x.retry_after>now() then return jsonb_build_object('status','retry_wait'); end if;
 end if;
 if exists(select 1 from public.clickdesk_qualitative_analyses q where q.clickdesk_ticket_id=p_ticket)
 or exists(select 1 from public.clickdesk_360_work_queue q where q.ticket_id=p_ticket and q.status='processing') then return jsonb_build_object('status','blocked'); end if;
 if not exists(select 1 from vision360_batch_private.control c where c.singleton and c.enabled and
   (select count(*) from vision360_batch_private.attempts a where a.started_day=(now() at time zone 'America/Sao_Paulo')::date) +
   (select count(*) from public.clickdesk_analyst_reading_attempts a where (a.started_at at time zone 'America/Sao_Paulo')::date=(now() at time zone 'America/Sao_Paulo')::date)
   < least(c.daily_cap,case when exists(select 1 from vision360_batch_private.recovery_dispatch d where d.singleton and d.enabled and d.expires_at>now()) then 50 else 20 end)) then return jsonb_build_object('status','blocked'); end if;
 token:=gen_random_uuid();
 if x.ticket_id is null then
   insert into public.clickdesk_analyst_readings(ticket_id,source_hash,analyst_id,original_label,transcript_hash,status,lease_token,lease_until)
   values(p_ticket,p_hash,p_analyst,r.original_label,p_transcript_hash,'processing',token,now()+interval '5 minutes');
 else
   update public.clickdesk_analyst_readings set status='processing',lease_token=token,lease_until=now()+interval '5 minutes',attempt_count=attempt_count+1,error_code=null,retry_after=null,updated_at=now() where ticket_id=p_ticket and source_hash=p_hash;
 end if;
 insert into public.clickdesk_analyst_reading_attempts(lease_token,ticket_id,source_hash) values(token,p_ticket,p_hash);
 return jsonb_build_object('status','claimed','token',token);
end $$;

create or replace function public.finish_analyst_reading(p_ticket text,p_hash text,p_token uuid,p_transcript_hash text,p_result jsonb,p_error text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare x public.clickdesk_analyst_readings;
begin
 select * into x from public.clickdesk_analyst_readings where ticket_id=p_ticket and source_hash=p_hash for update;
 if x.status<>'processing' or x.lease_token is distinct from p_token or x.lease_until<now() or x.transcript_hash<>p_transcript_hash then return false; end if;
 if p_error is null and (p_result is null or exists(select 1 from public.clickdesk_qualitative_analyses q where q.clickdesk_ticket_id=p_ticket) or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=p_hash and r.analyst_id=x.analyst_id and r.original_label=x.original_label)) then return false; end if;
 update public.clickdesk_analyst_readings set status=case when p_error is not null then 'failed' else 'completed' end,result=case when p_error is not null then null else p_result end,error_code=p_error,retry_after=case when p_error is not null then now()+interval '5 minutes' else null end,lease_token=null,lease_until=null,updated_at=now() where ticket_id=p_ticket and source_hash=p_hash;
 return true;
end $$;
revoke all on function public.claim_analyst_reading(text,text,uuid,text),public.finish_analyst_reading(text,text,uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.claim_analyst_reading(text,text,uuid,text),public.finish_analyst_reading(text,text,uuid,text,jsonb,text) to service_role;

-- Count these requests in the unchanged daily quota used by the automatic worker.
do $$
declare definition text; old_count text := '(select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone ''America/Sao_Paulo'')::date)'; old_guard text := 'and not exists(select 1 from vision360_batch_private.attempts t where t.status=''processing'')'; old_cap text := 'least(c.daily_cap,case when exists(select 1 from vision360_batch_private.recovery_dispatch d where d.singleton and d.enabled and d.expires_at>now()) then 50 else 20 end)';
begin
 select pg_get_functiondef('public.next_vision360_automatic_candidate(text)'::regprocedure) into definition;
 if position(old_count in definition)=0 then raise exception 'Unexpected automatic candidate definition; quota guard not installed'; end if;
 if position(old_guard in definition)=0 then raise exception 'Unexpected automatic candidate definition; concurrency guard not installed'; end if;
 definition:=replace(definition,old_guard,old_guard || ' and not exists(select 1 from public.clickdesk_analyst_readings ar where ar.ticket_id=q.ticket_id and ar.status=''processing'' and ar.lease_until>now())');
 -- Reserve two daily slots (or the entire limit if smaller) for analysts while
 -- keeping the existing overall provider cap and accounting for each attempt.
 definition:=replace(definition,old_count,'(' || old_count || ' + (select count(*) from public.clickdesk_analyst_reading_attempts ar where (ar.started_at at time zone ''America/Sao_Paulo'')::date=(now() at time zone ''America/Sao_Paulo'')::date))');
 if position(old_cap in definition)=0 then raise exception 'Unexpected automatic candidate cap'; end if;
 execute replace(definition,old_cap,'greatest(0,' || old_cap || '-2)');
end $$;
