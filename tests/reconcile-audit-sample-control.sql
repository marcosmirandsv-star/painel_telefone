-- Run only against an isolated database with the candidate functions installed.
-- Every state change is rolled back, including simulated admission and HTTP 429.
begin;
do $audit$
declare
  ids text[] := array['1081635','1081995','1082091','1081984','1082682',
    '1082779','1082761','1084696','1085121','1098594','1098604',
    '1098639','1127570','1127770','1127907'];
  i integer;
begin
  if (select count(*) from public.reconcile_audit_sample_runs) <> 0 or
    (select enabled or reserved_requests <> 0 from public.reconcile_audit_sample_control)
  then raise exception 'requires clean, disabled isolated control'; end if;

  if public.admit_reconcile_audit_sample(ids[1]) is not null then
    raise exception 'disabled gate admitted work'; end if;
  update public.reconcile_audit_sample_control
    set enabled=true, expires_at=clock_timestamp()+interval '1 hour';
  if public.admit_reconcile_audit_sample('invalid') is not null then
    raise exception 'out-of-scope ticket admitted'; end if;
  if public.admit_reconcile_audit_sample(ids[1]) is null then
    raise exception 'first admission failed'; end if;
  if public.admit_reconcile_audit_sample(ids[1]) is not null or
     public.admit_reconcile_audit_sample(ids[2]) is not null then
    raise exception 'duplicate or competing admission succeeded'; end if;
  if not public.finish_reconcile_audit_sample(ids[1], 'done', '{}'::jsonb) or
     public.finish_reconcile_audit_sample(ids[1], 'done', '{}'::jsonb) then
    raise exception 'settlement is not idempotent'; end if;
  for i in 2..15 loop
    if public.admit_reconcile_audit_sample(ids[i]) is null then
      raise exception 'admission % failed', i; end if;
    if i < 15 and not public.finish_reconcile_audit_sample(
      ids[i], 'stopped', '{"reason":"interrupted"}'::jsonb) then
      raise exception 'interruption % failed', i; end if;
  end loop;
  if (select reserved_requests from public.reconcile_audit_sample_control) <> 360 then
    raise exception '24 x 15 reservation did not reach 360'; end if;
  update public.reconcile_audit_sample_runs
    set deadline_at=clock_timestamp()-interval '1 second' where ticket_id=ids[15];
  if public.finish_reconcile_audit_sample(ids[15], 'done', '{}'::jsonb) then
    raise exception 'expired execution reported success'; end if;
  if (select status from public.reconcile_audit_sample_runs where ticket_id=ids[15]) <> 'stopped' then
    raise exception 'expired execution not stopped'; end if;
end $audit$;
rollback;

begin;
do $audit$
begin
  if (select count(*) from public.reconcile_audit_sample_runs) <> 0 or
    (select enabled or reserved_requests <> 0 from public.reconcile_audit_sample_control)
  then raise exception 'requires clean, disabled isolated control'; end if;
  update public.reconcile_audit_sample_control
    set enabled=true, expires_at=clock_timestamp()+interval '1 hour';
  if public.admit_reconcile_audit_sample('1081635') is null then
    raise exception 'admission failed'; end if;
  update public.reconcile_audit_sample_runs
    set deadline_at=clock_timestamp()-interval '1 second' where ticket_id='1081635';
  if public.finish_reconcile_audit_sample('1081635','stopped',
    '{"reason":"source_rate_limited"}'::jsonb) then
    raise exception 'expired 429 reported success'; end if;
  if (select enabled from public.reconcile_audit_sample_control) or
    (select result->>'reason' from public.reconcile_audit_sample_runs
      where ticket_id='1081635') <> 'source_rate_limited' or
    public.admit_reconcile_audit_sample('1081995') is not null then
    raise exception 'HTTP 429 failed to close the global gate'; end if;
end $audit$;
rollback;
