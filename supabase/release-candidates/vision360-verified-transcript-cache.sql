-- Cache of verified public text, not a second source of quantitative truth.
create table if not exists vision360_batch_private.verified_transcript_cache(
 ticket_id text primary key, analyst_id uuid not null, team_id uuid not null,
 source_hash text not null check(source_hash ~ '^[a-f0-9]{64}$'),
 ledger_version text not null, source_version text not null,
 exact_rated_at text not null, closed_at text not null,
 last_message_id text not null, last_public_at timestamptz not null,
 transcript text not null check(octet_length(transcript) between 40 and 2000000),
 transcript_hash text not null check(transcript_hash ~ '^[a-f0-9]{64}$'),
 coverage jsonb not null,
 captured_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '30 days'
);
alter table vision360_batch_private.verified_transcript_cache enable row level security;
revoke all on vision360_batch_private.verified_transcript_cache from public,anon,authenticated,service_role;

-- Returns only a snapshot bound to the currently known official vote and verified ledger.
-- No assertion is made about changes not yet captured by the official source.
create or replace function vision360_batch_private.current_verified_transcript(p_ticket text)
returns setof vision360_batch_private.verified_transcript_cache
language sql stable set search_path='' as $$
 select s.* from vision360_batch_private.verified_transcript_cache s
 join public.clickdesk_event_ratings r using(ticket_id)
 join public.clickdesk_final_ticket_ledger l using(ticket_id)
 join public.chat_analysts a on a.id=s.analyst_id and a.active and a.team_id=s.team_id
 where s.ticket_id=p_ticket and s.expires_at>now()
 and s.source_hash=r.source_hash and s.analyst_id=r.analyst_id and s.team_id=r.team_id
 and s.analyst_id=l.analyst_id and s.team_id=l.team_id and s.ledger_version=l.evidence_version
 and s.last_message_id=l.last_public_message_id and s.last_public_at=l.last_public_at
 and not l.rating_timestamp_warning and r.original_label in ('Bom','Ótimo','Ruim','Péssimo')
 and l.satisfaction_label=r.sentiment and date_trunc('minute',s.exact_rated_at::timestamptz)=date_trunc('minute',r.rated_at)
 and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=s.ticket_id)
 and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=r.ticket_id and v.analyst_id=r.analyst_id and v.team_id=r.team_id and v.source_hash=r.source_hash and v.rated_at=r.rated_at and v.occurred_date=r.occurred_date and v.original_label=r.original_label and v.sentiment=r.sentiment)
 and encode(extensions.digest(convert_to(s.transcript,'UTF8'),'sha256'),'hex')=s.transcript_hash;
$$;
revoke all on function vision360_batch_private.current_verified_transcript(text) from public,anon,authenticated;
grant execute on function vision360_batch_private.current_verified_transcript(text) to service_role;
grant select on vision360_batch_private.verified_transcript_cache to service_role;
-- A policy is required for the service role on environments without BYPASSRLS; all client roles remain denied.
create or replace function public.read_vision360_verified_transcript(p_ticket text,p_hash text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('transcript',s.transcript,'transcript_hash',s.transcript_hash,'coverage',s.coverage,
 'captured_at',s.captured_at,'exact_rated_at',s.exact_rated_at,'closed_at',s.closed_at,'source_version',s.source_version,
 'last_message_id',s.last_message_id,'last_public_at',s.last_public_at,'ledger_version',s.ledger_version)
 from vision360_batch_private.current_verified_transcript(p_ticket) s where s.source_hash=p_hash;
$$;
revoke all on function public.read_vision360_verified_transcript(text,text) from public,anon,authenticated;
grant execute on function public.read_vision360_verified_transcript(text,text) to service_role;

create or replace function public.save_vision360_verified_transcript(p_ticket text,p_hash text,p_lease uuid,p_transcript text,p_transcript_hash text,p_coverage jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare w public.clickdesk_360_work_queue; c vision360_batch_private.cohort; messages jsonb; saved vision360_batch_private.verified_transcript_cache;
begin
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.status<>'processing' or w.lease_token is distinct from p_lease or w.lease_until<=clock_timestamp() then return false;end if;
 select * into c from vision360_batch_private.cohort where ticket_id=p_ticket and source_hash=p_hash;
 if not found or c.automatic_evidence is null or c.analyst_id<>w.analyst_id or c.team_id<>w.team_id or c.satisfaction_label<>w.satisfaction_label then return false;end if;
 if p_transcript is null or octet_length(p_transcript) not between 40 and 2000000 or p_transcript_hash is distinct from encode(extensions.digest(convert_to(p_transcript,'UTF8'),'sha256'),'hex')
 or p_coverage->>'rating_hash' is distinct from p_hash or p_coverage->>'version' is distinct from c.automatic_evidence->>'source_version'
 or p_coverage->>'exact_rating_at' is distinct from c.automatic_evidence->>'exact_rated_at' or p_coverage->>'exact_closed_at' is distinct from c.automatic_evidence->>'closed_at'
 or p_coverage->>'mode' is distinct from 'snapshot_verified' or p_coverage->'text_only' is distinct from 'true'::jsonb
 or p_coverage->'partial' is distinct from 'true'::jsonb or p_coverage->'exhaustive' is distinct from 'false'::jsonb
 or p_coverage->>'cache_scope' is distinct from 'public_text_before_rating' then return false;end if;
 messages:=p_transcript::jsonb;
 if jsonb_typeof(messages) is distinct from 'array' then return false;end if;
 if jsonb_array_length(messages) not between 1 and 10000 then return false;end if;
 if exists(select 1 from jsonb_array_elements(messages) m where jsonb_typeof(m) is distinct from 'object'
 or m->>'visibility' is distinct from 'public' or coalesce(m->>'id','')='' or coalesce(m->>'authorName','')='' or coalesce(m->>'authorType','')=''
 or jsonb_typeof(m->'text') is distinct from 'string' or coalesce(m->>'timestamp','')=''
 or (m->>'timestamp')::timestamptz>=(c.automatic_evidence->>'exact_rated_at')::timestamptz)
 or (select count(distinct m->>'id') from jsonb_array_elements(messages) m)<>jsonb_array_length(messages)
 or not exists(select 1 from jsonb_array_elements(messages) m join public.chat_analysts a on a.id=w.analyst_id
 where m->>'id'=c.last_message_id and (m->>'timestamp')::timestamptz=(c.automatic_evidence->>'last_public_at')::timestamptz
 and m->>'authorType' in ('agent','human') and lower(trim(m->>'authorName'))=lower(trim(a.name))) then return false;end if;
 -- Preserve an unexpired snapshot. Only a genuinely invalidated or expired version can be replaced.
 select * into saved from vision360_batch_private.current_verified_transcript(p_ticket);
 if found then return saved.transcript_hash=p_transcript_hash and saved.source_hash=p_hash and saved.source_version=c.automatic_evidence->>'source_version';end if;
 insert into vision360_batch_private.verified_transcript_cache(ticket_id,analyst_id,team_id,source_hash,ledger_version,source_version,exact_rated_at,closed_at,last_message_id,last_public_at,transcript,transcript_hash,coverage)
 values(p_ticket,w.analyst_id,w.team_id,p_hash,c.automatic_evidence->>'ledger_version',c.automatic_evidence->>'source_version',c.automatic_evidence->>'exact_rated_at',c.automatic_evidence->>'closed_at',c.last_message_id,(c.automatic_evidence->>'last_public_at')::timestamptz,p_transcript,p_transcript_hash,p_coverage)
 on conflict(ticket_id) do update set analyst_id=excluded.analyst_id,team_id=excluded.team_id,source_hash=excluded.source_hash,ledger_version=excluded.ledger_version,source_version=excluded.source_version,exact_rated_at=excluded.exact_rated_at,closed_at=excluded.closed_at,last_message_id=excluded.last_message_id,last_public_at=excluded.last_public_at,transcript=excluded.transcript,transcript_hash=excluded.transcript_hash,coverage=excluded.coverage,captured_at=clock_timestamp(),expires_at=clock_timestamp()+interval '30 days';
 if not exists(select 1 from vision360_batch_private.current_verified_transcript(p_ticket)) then raise exception 'Snapshot identity no longer verified';end if;
 return true;
end $$;
revoke all on function public.save_vision360_verified_transcript(text,text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_vision360_verified_transcript(text,text,uuid,text,text,jsonb) to service_role;
-- Physical deletion of expired operational text; no changes to historical reports.
select cron.schedule('vision360-transcript-cache-retention','13 6 * * *',$job$delete from vision360_batch_private.verified_transcript_cache where expires_at<=now()$job$);
