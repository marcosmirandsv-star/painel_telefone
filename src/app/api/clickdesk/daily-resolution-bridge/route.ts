import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {ApiError, authorizeClickDeskSessionClient, handle, json} from '@/lib/chat-integration-server'
import {qualitativeDisplayStatus} from '@/lib/qualitative-display'

export const runtime = 'nodejs'

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
function validDate(value: string) {
  return /^20\d{2}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
}

/**
 * Read-only, evidence-first bridge for the daily ruler. This never claims the
 * official resolved count is explained by ticket rows without reconciliation.
 * It never writes the ledger, votes, analyses, or any processing queue.
 */
export async function GET(request: Request) {
  return handle(async () => {
    if (!isChatProductionEnabled()) throw new ApiError(404, 'Chat indisponível.')
    const access = await authorizeClickDeskSessionClient(request)
    const params = new URL(request.url).searchParams
    for (const key of params.keys())
      if (!['date', 'analyst_id'].includes(key) || params.getAll(key).length !== 1)
        throw new ApiError(400, 'Filtro inválido.')
    const date = params.get('date') ?? ''
    const requested = params.get('analyst_id') ?? ''
    if (!validDate(date) || (requested && !uuid.test(requested)))
      throw new ApiError(400, 'Data ou analista inválido.')
    if (!access.isManagement && requested && requested !== access.chatAnalystId)
      throw new ApiError(403, 'Consulta restrita aos próprios tickets.')
    const analystId = access.isManagement ? requested : access.chatAnalystId
    if (!analystId) throw new ApiError(400, 'Selecione um analista.')

    const admin = access.admin
    const {data: source, error} = await admin.from('clickdesk_chat_resolutions')
      .select('clickdesk_ticket_id,resolved_at,resolved_date,analyst_id,team_id,identity_role,source')
      .eq('resolved_date', date).eq('analyst_id', analystId)
      .order('clickdesk_ticket_id').limit(1001)
    if (error) throw new ApiError(503, 'Resoluções indisponíveis.')
    if ((source?.length ?? 0) > 1000) throw new ApiError(422, 'Dia excede o limite seguro.')
    const ids = [...new Set((source ?? []).map(row => row.clickdesk_ticket_id))]
    if (ids.length === 0) return json({date, analyst_id: analystId, tickets: [],
      resolution_rows: 0, coverage: 'unverified',
      note: 'Não há resoluções por ticket comprovadas neste dia. O volume oficial permanece independente.'})

    // Only correlate already persisted data. A vote's date is its captured
    // rating period, not evidence of the ticket's resolution date.
    const [ledger, pending, votes, analyses] = await Promise.all([
      admin.from('clickdesk_final_ticket_ledger')
        .select('ticket_id,analyst_id,last_public_at,occurred_date,satisfaction_label')
        .in('ticket_id', ids),
      admin.from('clickdesk_final_ticket_pending').select('ticket_id').in('ticket_id', ids),
      admin.from('clickdesk_official_period_votes')
        .select('ticket_id,analyst_id,rated_at,sentiment,original_label')
        .eq('analyst_id', analystId).in('ticket_id', ids)
        .lte('period_start', date).gte('period_end', date),
      admin.from('clickdesk_qualitative_analyses')
        .select('clickdesk_ticket_id,analyst_id,occurred_date,satisfaction_label,analysis,validation_status')
        .eq('analyst_id', analystId).in('clickdesk_ticket_id', ids),
    ])
    if (ledger.error || pending.error || votes.error || analyses.error)
      throw new ApiError(503, 'Não foi possível conferir as evidências relacionadas.')
    const blocked = new Set((pending.data ?? []).map(row => row.ticket_id))
    const tickets = (source ?? []).map(row => {
      const identity = (ledger.data ?? []).find(item => item.ticket_id === row.clickdesk_ticket_id &&
        item.analyst_id === analystId)
      const rating = (votes.data ?? []).filter(item => item.ticket_id === row.clickdesk_ticket_id)
      const cached = (analyses.data ?? []).find(item => item.clickdesk_ticket_id === row.clickdesk_ticket_id)
      return {
        ticket_id: row.clickdesk_ticket_id,
        resolved_at: row.resolved_at,
        resolved_date: row.resolved_date,
        resolution_source: row.source,
        closure_author: row.identity_role,
        last_human_at: identity?.last_public_at ?? null,
        last_human_date: identity?.occurred_date ?? null,
        attribution_verified: !!identity && !blocked.has(row.clickdesk_ticket_id),
        ratings: rating.map(item => ({rated_at: item.rated_at, sentiment: item.sentiment,
          original_label: item.original_label})),
        analysis_status: identity && !blocked.has(row.clickdesk_ticket_id)
          ? qualitativeDisplayStatus(cached ?? null, identity) : 'unavailable',
      }
    })
    return json({date, analyst_id: analystId, tickets, resolution_rows: tickets.length,
      coverage: 'unverified',
      note: 'Lista de resoluções disponíveis; compare com o total oficial antes de declarar cobertura completa.'})
  })
}
