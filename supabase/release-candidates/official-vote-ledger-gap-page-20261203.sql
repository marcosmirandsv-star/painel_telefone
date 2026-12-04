-- PREPARADO, NÃO APLICADO. Diagnóstico somente leitura; não modifica votos, ledger ou indicadores.
-- Invocador com service_role; não conceder a anon/authenticated.
begin;
create or replace function public.clickdesk_official_vote_ledger_gap_page(
  p_start date, p_end date, p_cursor text default '', p_limit integer default 50
)
returns table(
  ticket_id text, vote_count bigint, latest_rated_at timestamptz,
  has_ledger boolean, pending_reason text, in_inventory boolean,
  in_chat_capture boolean, latest_event_matches boolean
)
language plpgsql stable security invoker set search_path = '' set statement_timeout = '5s' as $$
begin
  if p_start is null or p_end is null or p_start > p_end or p_end-p_start > 92
     or p_cursor is null or length(p_cursor)>80 or p_limit is null or p_limit<1 or p_limit>100 then
    raise exception 'Invalid gap page parameters' using errcode='22023';
  end if;
  return query
  with selected as materialized (
    select distinct v.ticket_id collate "C" as ticket_id
    from public.clickdesk_official_period_votes v
    where v.period_start=p_start and v.period_end=p_end
      and v.ticket_id collate "C">p_cursor collate "C"
      and not exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=v.ticket_id)
    order by ticket_id limit p_limit
  )
  select s.ticket_id,
    (select count(*) from public.clickdesk_official_period_votes v
      where v.period_start=p_start and v.period_end=p_end and v.ticket_id=s.ticket_id),
    (select max(v.rated_at) from public.clickdesk_official_period_votes v
      where v.period_start=p_start and v.period_end=p_end and v.ticket_id=s.ticket_id),
    exists(select 1 from public.clickdesk_final_ticket_ledger l where l.ticket_id=s.ticket_id),
    (select p.reason from public.clickdesk_final_ticket_pending p where p.ticket_id=s.ticket_id),
    exists(select 1 from public.clickdesk_period_inventory_candidates i
      where i.period_key=to_char(p_start,'YYYY-MM') and i.ticket_id=s.ticket_id),
    exists(select 1 from public.clickdesk_chat_capture_queue c where c.ticket_id=s.ticket_id),
    exists(select 1 from public.clickdesk_official_period_votes v
      join public.clickdesk_event_ratings e on e.ticket_id=v.ticket_id
        and e.source_hash=v.source_hash and e.rated_at=v.rated_at
      where v.period_start=p_start and v.period_end=p_end and v.ticket_id=s.ticket_id)
  from selected s order by s.ticket_id collate "C";
end $$;
revoke all on function public.clickdesk_official_vote_ledger_gap_page(date,date,text,integer) from public,anon,authenticated;
grant execute on function public.clickdesk_official_vote_ledger_gap_page(date,date,text,integer) to service_role;
commit;
