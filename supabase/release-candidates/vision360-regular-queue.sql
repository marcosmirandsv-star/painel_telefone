-- Regular queue: reuse the existing calibrated worker, lease, cap, attempts and insert-only result.
-- No backfill, provider call or queue mutation is performed by this migration.
begin;
alter table vision360_batch_private.cohort add column automatic_evidence jsonb;
-- Only the existing server role may insert a newly verified cohort member; no client grant, update or delete.
grant insert(ticket_id,source_hash,analyst_id,team_id,occurred_date,satisfaction_label,rated_at,last_message_id,automatic_evidence) on vision360_batch_private.cohort to service_role;
create function public.next_vision360_automatic_candidate(p_ticket text default null)
returns table(ticket_id text,analyst_id uuid,team_id uuid,occurred_date date,satisfaction_label text,analyst_name text,rated_at timestamptz,source_hash text,last_public_message_id text,last_public_at timestamptz,evidence_version text,original_label text)
language sql volatile security invoker set search_path='' as $fn$
 -- Reconcile only expired leases created by this automatic routine, never restart them.
 with expired as (
  update public.clickdesk_360_work_queue w set status='failed',error_code='worker_lease_expired',lease_token=null,lease_until=null,updated_at=clock_timestamp()
  where p_ticket is null and w.status='processing' and w.lease_until<clock_timestamp()
  and exists(select 1 from vision360_batch_private.cohort c join vision360_batch_private.attempts t using(ticket_id)
   where c.ticket_id=w.ticket_id and c.automatic_evidence is not null and t.lease_token=w.lease_token and t.status='processing')
  returning w.ticket_id
 )
 select q.ticket_id,q.analyst_id,q.team_id,q.occurred_date,q.satisfaction_label,a.name,r.rated_at,r.source_hash,l.last_public_message_id,l.last_public_at,l.evidence_version,r.original_label
 from public.clickdesk_360_work_queue q
 join public.clickdesk_final_ticket_ledger l using(ticket_id)
 join public.clickdesk_event_ratings r using(ticket_id)
 join public.chat_analysts a on a.id=q.analyst_id
 where (p_ticket is null or q.ticket_id=p_ticket)
 and q.status='pending' and q.attempts=0 and q.lease_token is null and q.lease_until is null and q.next_attempt_at<=now()
 and q.satisfaction_label in ('positive','negative') and r.original_label in ('Bom','Ótimo','Ruim','Péssimo')
 and q.analyst_id=l.analyst_id and q.analyst_id=r.analyst_id
 and q.team_id=l.team_id and q.team_id=r.team_id and a.team_id=q.team_id and a.active
 and q.occurred_date=l.occurred_date and r.occurred_date=q.occurred_date
 and q.satisfaction_label=l.satisfaction_label and q.satisfaction_label=r.sentiment
 and not l.rating_timestamp_warning and l.evidence_version is not null and l.last_public_at<=r.rated_at+interval '59 seconds'
 and r.source_hash ~ '^[a-f0-9]{64}$'
 and not exists(select 1 from public.clickdesk_final_ticket_pending p where p.ticket_id=q.ticket_id)
 and not exists(select 1 from public.clickdesk_qualitative_analyses x where x.clickdesk_ticket_id=q.ticket_id)
 and not exists(select 1 from vision360_batch_private.cohort c where c.ticket_id=q.ticket_id)
 and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=q.ticket_id and v.analyst_id=q.analyst_id and v.team_id=q.team_id and v.rated_at=r.rated_at and v.occurred_date=q.occurred_date and v.sentiment=q.satisfaction_label and v.source_hash=r.source_hash and v.original_label=r.original_label)
 and exists(select 1 from vision360_batch_private.control c where c.singleton and c.enabled
  and (select count(*) from vision360_batch_private.attempts t where t.started_day=(now() at time zone 'America/Sao_Paulo')::date)<least(c.daily_cap,20))
 and not exists(select 1 from public.clickdesk_360_work_queue w where w.status='processing')
 and not exists(select 1 from vision360_batch_private.attempts t where t.status='processing')
 and not exists(select 1 from (select count(*) filter(where t.status='failed') failures,count(*) filter(where t.status in ('done','failed')) settled
 from vision360_batch_private.attempts t where not exists(select 1 from vision360_batch_private.dispositions d where d.lease_token=t.lease_token and d.classification='terminal_inconclusive_no_ai')) f where f.failures*10>f.settled*3)
 order by (q.satisfaction_label='negative') desc,q.next_attempt_at,q.occurred_date desc,q.ticket_id
 limit 1;
$fn$;
create function public.claim_vision360_automatic_work(p_ticket text,p_rating_hash text,p_exact_rated_at text,p_closed_at text,p_last_message_id text,p_last_public_at timestamptz,p_ledger_version text,p_source_version text)
returns setof public.clickdesk_360_work_queue language plpgsql security invoker set search_path='' as $fn$
declare c record; ctl vision360_batch_private.control; w public.clickdesk_360_work_queue; token uuid; exact_at timestamptz; closed_at timestamptz;
begin
 if p_ticket is null or p_rating_hash is null or p_exact_rated_at is null or p_closed_at is null or p_last_message_id is null or p_last_public_at is null or p_ledger_version is null or p_source_version is null then return;end if;
 exact_at:=p_exact_rated_at::timestamptz;closed_at:=p_closed_at::timestamptz;
 if p_last_public_at>closed_at or closed_at>=exact_at then return;end if;
 perform pg_advisory_xact_lock(hashtext('vision360-batch20-20261126'));
 select * into ctl from vision360_batch_private.control where singleton for update;
 if not found or not ctl.enabled then return;end if;
 select * into w from public.clickdesk_360_work_queue q where q.ticket_id=p_ticket for update;
 if not found or w.status<>'pending' or w.attempts<>0 or w.lease_token is not null then return;end if;
 select * into c from public.next_vision360_automatic_candidate(p_ticket);
 if not found or c.source_hash is distinct from p_rating_hash or c.last_public_message_id is distinct from p_last_message_id
 or c.last_public_at is distinct from p_last_public_at or c.evidence_version is distinct from p_ledger_version
 or date_trunc('minute',c.rated_at)<>date_trunc('minute',exact_at) then return;end if;
 token:=gen_random_uuid();
 insert into vision360_batch_private.cohort(ticket_id,source_hash,analyst_id,team_id,occurred_date,satisfaction_label,rated_at,last_message_id,automatic_evidence)
 values(p_ticket,p_rating_hash,c.analyst_id,c.team_id,c.occurred_date,c.satisfaction_label,c.rated_at,c.last_public_message_id,
 jsonb_build_object('ledger_version',p_ledger_version,'last_public_at',p_last_public_at,'exact_rated_at',p_exact_rated_at,'closed_at',p_closed_at,'source_version',p_source_version,'original_label',c.original_label));
 insert into vision360_batch_private.attempts(lease_token,ticket_id,attempt_no,started_day,status)
 values(token,p_ticket,1,(clock_timestamp() at time zone 'America/Sao_Paulo')::date,'processing');
 return query update public.clickdesk_360_work_queue q set status='processing',attempts=1,lease_token=token,lease_until=clock_timestamp()+interval '5 minutes',error_code=null,updated_at=clock_timestamp()
 where q.ticket_id=p_ticket and q.status='pending' and q.attempts=0 and q.lease_token is null returning q.*;
end;$fn$;
revoke all on function public.next_vision360_automatic_candidate(text),public.claim_vision360_automatic_work(text,text,text,text,text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.next_vision360_automatic_candidate(text),public.claim_vision360_automatic_work(text,text,text,text,text,timestamptz,text,text) to service_role;
CREATE OR REPLACE FUNCTION public.finish_clickdesk_360_activation(p_ticket text, p_lease uuid, p_analysis jsonb, p_model text, p_hash text, p_characters integer, p_rating_hash text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare w public.clickdesk_360_work_queue; l public.clickdesk_final_ticket_ledger; n integer; automatic jsonb;
begin
 select automatic_evidence into automatic from vision360_batch_private.cohort where ticket_id=p_ticket and source_hash=p_rating_hash;
 if automatic is null then
 if p_ticket not in ('1093401','1092857','1094762','1088556','1092484','1085727','1085038','1086522','1097756','1083324','1097741','1098046','1097337','1098236','1096736','1098548','1095970','1098557','1096509','1098478') then return false;end if;
 if p_rating_hash is distinct from (case p_ticket
 when '1093401' then 'd5d400262b1d93e2268058c2255137018bc53fe93e6fb51ad9dee9868609cb6f'
 when '1092857' then 'c8cf622a063ed6feedc55a3642cbaec8a86b0e3c14e3adc862b94a302cb76033'
 when '1094762' then '652a27e689bd1eec03baa2eab0ae963a77026c45c24be44c605d0ce6a72d705f'
 when '1088556' then '5725f758902379c074ddf85014270870af9b4a5d1a87d3631e4a1d3a9ba870f3'
 when '1092484' then 'b6fa77fd7665b1c573a06d7308ef1457d8417a1eb64fb70f3f7f09cb30bd5720'
 when '1085727' then 'd0d4cc9e2f36440df99520df397028e8b7c4fd6b6112d32fc4391cc6596e9d4a'
 when '1085038' then '94336f2ee8cf7bf02f894fcd1ed7d5191193a48508bfc220b2da5ade7f20c0f6'
 when '1086522' then '4f8e9bdc62acab52b241c99f129b06e81adc82db5b6e80c05421b4b4ceaee5f9'
 when '1097756' then '03703be06bc09a8504554d115b726dc2233917e7d1b977cb476c83f9229e31f7'
 when '1083324' then '46e05da9bf9a8f642b1d7c82c9abc1df1b77b57661bd1fa501c31000edc9a419'
 when '1097741' then 'ce69a8075d77b58b3f0fe67b8375d4bc9dff27b7b3084b62179d01340cf8e0a8'
 when '1098046' then '64328f1881d3e0cc8c3b218f0ef62ff662e7dd5b989139909346f0f4a2c77969'
 when '1097337' then '65f5e7eb0b085364f97a1af7394cde84a22a2578a863c81698baaba9f5e504ad'
 when '1098236' then 'bd3ecd72bbfb29e0421f3aea7353b87cef8de048d9a1f2677187386a184320bf'
 when '1096736' then 'a549ddb3855b611a93ae82d1c2c00fd0c08de0582b01dc03123acd764536b625'
 when '1098548' then '40e162f98ac682c9d4a774b5f2f7ab2991a4bfe99dafd05ae61040ea9c7d631c'
 when '1095970' then 'a60db62b032218599df05501b0837baef60adef3ec9a1465331bf77568875f38'
 when '1098557' then '5334df14eef8f55b2e1fe8af34e1da753ecc7118e8b7d5293d355981e1b2e67e'
 when '1096509' then 'd4a4bb242e4fd48480a6b9cb30b84eaba200a96b626cdf4ae9528a27865977a4'
 when '1098478' then '79602fdb8e47efa27a8d26b32fc305e2df5fea12e8fe9c1310abdc4c1870f924' end) then return false;end if;
 end if;
 select * into w from public.clickdesk_360_work_queue where ticket_id=p_ticket for update;
 if not found or w.status<>'processing' or w.lease_token is distinct from p_lease
  or w.lease_until is null or w.lease_until<=clock_timestamp() then return false;end if;
 select * into l from public.clickdesk_final_ticket_ledger where ticket_id=p_ticket for share;
 if not found or l.analyst_id<>w.analyst_id or l.team_id<>w.team_id
  or l.satisfaction_label is distinct from w.satisfaction_label or l.occurred_date<>w.occurred_date
  or exists(select 1 from public.clickdesk_final_ticket_pending where ticket_id=p_ticket)
  or not exists(select 1 from public.chat_analysts where id=l.analyst_id and active)
  or not exists(select 1 from public.clickdesk_event_ratings r where r.ticket_id=p_ticket and r.source_hash=p_rating_hash and r.analyst_id=l.analyst_id)
 then return false;end if;
 if automatic is not null and (
  not exists(select 1 from vision360_batch_private.cohort c join vision360_batch_private.attempts t using(ticket_id)
   join public.clickdesk_event_ratings r using(ticket_id)
   where c.ticket_id=p_ticket and t.lease_token=p_lease and t.status='processing'
   and c.source_hash=p_rating_hash and c.analyst_id=w.analyst_id and c.team_id=w.team_id
   and c.occurred_date=w.occurred_date and c.satisfaction_label=w.satisfaction_label
   and r.source_hash=c.source_hash and r.analyst_id=c.analyst_id and r.team_id=c.team_id
   and r.rated_at=c.rated_at and r.occurred_date=c.occurred_date and r.original_label=automatic->>'original_label'
   and r.sentiment=w.satisfaction_label
   and l.last_public_message_id=c.last_message_id and not l.rating_timestamp_warning
   and l.last_public_at=(automatic->>'last_public_at')::timestamptz
   and l.evidence_version=automatic->>'ledger_version'
   and exists(select 1 from public.clickdesk_official_period_votes v where v.ticket_id=c.ticket_id
    and v.analyst_id=c.analyst_id and v.team_id=c.team_id and v.rated_at=c.rated_at and v.occurred_date=c.occurred_date and v.sentiment=c.satisfaction_label and v.source_hash=c.source_hash and v.original_label=r.original_label))
  or p_analysis->'_source_coverage'->>'rating_hash' is distinct from p_rating_hash
  or p_analysis->'_source_coverage'->>'version' is distinct from automatic->>'source_version'
  or p_analysis->'_source_coverage'->>'exact_rating_at' is distinct from automatic->>'exact_rated_at'
  or p_analysis->'_source_coverage'->>'exact_closed_at' is distinct from automatic->>'closed_at'
  or p_analysis->'_source_coverage'->>'mode' is distinct from 'snapshot_verified'
  or p_analysis->'_source_coverage'->'text_only' is distinct from 'true'::jsonb
  or p_analysis->'_source_coverage'->'partial' is distinct from 'true'::jsonb
  or p_analysis->'_source_coverage'->'exhaustive' is distinct from 'false'::jsonb
  or p_analysis->'_two_independent_readings' is distinct from 'true'::jsonb
  or p_analysis->'primary_cause'->>'category' is distinct from 'unclear'
  or p_analysis->'primary_cause'->>'confidence' is distinct from 'low'
  or not (case when jsonb_typeof(p_analysis->'evidence_refs')='array' then jsonb_array_length(p_analysis->'evidence_refs') between 1 and 6 else false end)
  or not (case when jsonb_typeof(p_analysis->'_independent_readings')='array' then jsonb_array_length(p_analysis->'_independent_readings')=2 else false end)
 ) then return false; end if;
 if p_characters<40 or p_hash !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_analysis)<>'object'
  or p_analysis->>'exclusion_eligible' is distinct from 'false'
  or p_analysis->>'_analysis_version' is distinct from '3' then raise exception 'Invalid activation result';end if;
 insert into public.clickdesk_qualitative_analyses(
  clickdesk_ticket_id,analyst_id,occurred_date,area,satisfaction_label,analysis,model,
  transcript_hash,transcript_characters,created_by,validation_status,updated_at
 ) values(p_ticket,l.analyst_id,l.occurred_date,l.area,l.satisfaction_label,p_analysis,p_model,
  p_hash,p_characters,null,'pending',clock_timestamp())
 on conflict(clickdesk_ticket_id) do nothing;
 get diagnostics n=row_count;
 if n<>1 then
  update public.clickdesk_360_work_queue set status='failed',error_code='analysis_already_exists',
   lease_token=null,lease_until=null,updated_at=clock_timestamp() where ticket_id=p_ticket;
  return false;
 end if;
 update public.clickdesk_360_work_queue set status='done',completed_at=clock_timestamp(),error_code=null,
  lease_token=null,lease_until=null,updated_at=clock_timestamp() where ticket_id=p_ticket;
 return true;
end;
$function$;
commit;
