-- Independent on-demand reports. Existing management decisions and CSAT are untouched.
create table if not exists public.clickdesk_neutral_audit_reports (
 id bigint generated always as identity primary key,
 ticket_id text not null references public.clickdesk_event_ratings(ticket_id),
 source_hash text not null,
 transcript_hash text not null,
 prompt_version text not null,
 model text,
 status text not null check (status in ('processing','completed','failed')),
 phase text not null,
 report jsonb,
 error_code text,
 requested_by uuid not null references public.profiles(id),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 lease_token uuid,
 lease_until timestamptz,
 supersedes_id bigint references public.clickdesk_neutral_audit_reports(id)
);
create unique index if not exists clickdesk_neutral_audit_one_processing
 on public.clickdesk_neutral_audit_reports(ticket_id) where status='processing';
create index if not exists clickdesk_neutral_audit_lookup
 on public.clickdesk_neutral_audit_reports(ticket_id,id desc);
alter table public.clickdesk_neutral_audit_reports enable row level security;
revoke all on public.clickdesk_neutral_audit_reports from public,anon,authenticated;
grant select,insert,update on public.clickdesk_neutral_audit_reports to service_role;

create table if not exists public.clickdesk_neutral_manual_notes (
 id bigint generated always as identity primary key,
 ticket_id text not null references public.clickdesk_event_ratings(ticket_id),
 source_hash text not null,
 author_id uuid not null references public.profiles(id),
 observation text not null check(char_length(observation) between 10 and 5000),
 evidence text not null default '',
 report_id bigint references public.clickdesk_neutral_audit_reports(id),
 created_at timestamptz not null default now()
);
create index if not exists clickdesk_neutral_manual_notes_lookup on public.clickdesk_neutral_manual_notes(ticket_id,id desc);
alter table public.clickdesk_neutral_manual_notes enable row level security;
revoke all on public.clickdesk_neutral_manual_notes from public,anon,authenticated;
grant select,insert on public.clickdesk_neutral_manual_notes to service_role;

create or replace function public.claim_clickdesk_neutral_audit(
 p_ticket text,p_source_hash text,p_transcript_hash text,p_prompt_version text,p_reviewer uuid,p_force boolean default false
) returns jsonb language plpgsql security definer set search_path to '' as $$
declare r public.clickdesk_event_ratings; existing public.clickdesk_neutral_audit_reports; new_id bigint; token uuid;
begin
 if p_ticket !~ '^\d{1,20}$' or p_source_hash !~ '^[a-f0-9]{64}$'
    or p_transcript_hash !~ '^[a-f0-9]{64}$' or length(p_prompt_version) not between 3 and 100 then return jsonb_build_object('state','invalid'); end if;
 if not exists(select 1 from public.profiles where id=p_reviewer and lower(role::text) in ('master','coordenadora','coordinator')) then return jsonb_build_object('state','forbidden'); end if;
 select * into r from public.clickdesk_event_ratings where ticket_id=p_ticket;
 if r.ticket_id is null or r.source_hash<>p_source_hash or r.original_label<>'Neutro' or r.sentiment<>'negative'
    or r.rated_at < '2026-11-01 03:00:00+00'::timestamptz or r.rated_at >= '2026-12-01 03:00:00+00'::timestamptz then return jsonb_build_object('state','stale'); end if;
 perform pg_advisory_xact_lock(hashtextextended(p_ticket,614270));
 select * into existing from public.clickdesk_neutral_audit_reports where ticket_id=p_ticket and status='processing' order by id desc limit 1 for update;
 if existing.id is not null and existing.lease_until>now() then return jsonb_build_object('state','processing','id',existing.id); end if;
 if existing.id is not null then update public.clickdesk_neutral_audit_reports set status='failed',phase='expired',error_code='lease_expired',lease_token=null,lease_until=null,finished_at=now() where id=existing.id; end if;
 if not p_force then
  select * into existing from public.clickdesk_neutral_audit_reports where ticket_id=p_ticket and source_hash=p_source_hash
    and transcript_hash=p_transcript_hash and prompt_version=p_prompt_version and status='completed' order by id desc limit 1;
  if existing.id is not null then return jsonb_build_object('state','cached','id',existing.id); end if;
 end if;
 token:=gen_random_uuid();
 insert into public.clickdesk_neutral_audit_reports(ticket_id,source_hash,transcript_hash,prompt_version,status,phase,requested_by,lease_token,lease_until,supersedes_id)
 values(p_ticket,p_source_hash,p_transcript_hash,p_prompt_version,'processing','transcript_retrieved',p_reviewer,token,now()+interval '5 minutes',
   (select id from public.clickdesk_neutral_audit_reports where ticket_id=p_ticket order by id desc limit 1)) returning id into new_id;
 return jsonb_build_object('state','claimed','id',new_id,'token',token);
end $$;
revoke all on function public.claim_clickdesk_neutral_audit(text,text,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_clickdesk_neutral_audit(text,text,text,text,uuid,boolean) to service_role;

create or replace function public.finish_clickdesk_neutral_audit(
 p_id bigint,p_token uuid,p_source_hash text,p_transcript_hash text,p_report jsonb,p_model text,p_error text default null
) returns boolean language plpgsql security definer set search_path to '' as $$
declare a public.clickdesk_neutral_audit_reports; r public.clickdesk_event_ratings;
begin
 select * into a from public.clickdesk_neutral_audit_reports where id=p_id for update;
 if a.id is null or a.status<>'processing' or a.lease_token<>p_token or a.lease_until<now()
   or a.source_hash<>p_source_hash or a.transcript_hash<>p_transcript_hash then return false; end if;
 select * into r from public.clickdesk_event_ratings where ticket_id=a.ticket_id;
 if r.source_hash<>a.source_hash then return false; end if;
 update public.clickdesk_neutral_audit_reports set status=case when p_error is null then 'completed' else 'failed' end,
   phase=case when p_error is null then 'completed' else 'failed' end,report=case when p_error is null then p_report else null end,
   model=p_model,error_code=p_error,lease_token=null,lease_until=null,finished_at=now() where id=p_id;
 return true;
end $$;
revoke all on function public.finish_clickdesk_neutral_audit(bigint,uuid,text,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.finish_clickdesk_neutral_audit(bigint,uuid,text,text,jsonb,text,text) to service_role;

