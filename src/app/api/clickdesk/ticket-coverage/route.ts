import { isChatProductionEnabled } from '@/lib/chat-production-gate'
import { ApiError, authorizeClickDeskSessionClient, handle, json } from '@/lib/chat-integration-server'
import { readFinalLedger } from '@/lib/clickdesk-ledger-server'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  return handle(async () => {
    if (!isChatProductionEnabled()) throw new ApiError(404, 'Chat oficial ainda não habilitado.')
    const access = await authorizeClickDeskSessionClient(request)
    const params = new URL(request.url).searchParams
    for (const key of params.keys()) {
      if (!['start', 'end', 'analyst_id'].includes(key) || params.getAll(key).length !== 1)
        throw new ApiError(400, 'Parâmetro desconhecido ou repetido.')
    }
    const start = params.get('start') ?? ''
    const end = params.get('end') ?? ''
    const requested = params.get('analyst_id')
    const validDate = (date: string) => /^20\d{2}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(Date.parse(date)) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date
    if (!validDate(start) || !validDate(end) || start > end || Date.parse(end) - Date.parse(start) > 31 * 86400000)
      throw new ApiError(400, 'Selecione um intervalo válido de até um mês.')
    if (requested && !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requested))
      throw new ApiError(400, 'Analista inválido.')
    if (!access.isManagement && requested && requested !== access.chatAnalystId)
      throw new ApiError(403, 'Consulta restrita aos próprios tickets.')
    const analystId = access.isManagement ? requested : access.chatAnalystId
    if (!analystId) throw new ApiError(403, 'Perfil sem vínculo individual.')
    const rows = await readFinalLedger(access.admin, { start, end, analystId })
    const days = new Map<string, number>()
    for (const row of rows) days.set(row.occurred_date, (days.get(row.occurred_date) ?? 0) + 1)
    return json({ source: 'clickdesk_final_ticket_ledger', analyst_id: analystId,
      period: { start, end }, confirmed_count: rows.length,
      days: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, confirmed_count]) => ({ date, confirmed_count })),
      complete: false,
    })
  })
}
