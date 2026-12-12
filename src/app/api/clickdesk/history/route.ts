import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {
  ApiError,
  authorizeClickDeskSessionClient,
  handle,
  json,
} from '@/lib/chat-integration-server'
import { getServerSupabaseConfig } from '@/lib/runtime-environment'
import { adminClient } from '@/lib/integration-server'
import { readFinalLedger, readLedgerCoverageForAccess } from '@/lib/clickdesk-ledger-server'
import {loadOfficialPeriodRows} from '@/lib/clickdesk-official-metrics'
import {clickDeskPublicationDay} from '@/lib/clickdesk-publication'
import {chatMetricTotals} from '@/lib/chat-metric-totals'

export const runtime = 'nodejs'
export const maxDuration = 300

type ClosureAnalyst = {
  analyst_id?: string
  name?: string
  team_id?: string | null
  team_name?: string | null
  csat_goal?: number | null
  review_goal?: number | null
  attendances?: number
  positive_reviews?: number
  negative_reviews?: number
  reviews?: number
  csat?: number | null
  review_percentage?: number | null
}

type ClosurePayload = {
  fonte?: string
  regras?: string
  mes?: string
  analistas?: ClosureAnalyst[]
}

type HistoryPoint = {
  month: string
  label: string
  source: 'official' | 'live'
  metric_source?: string
  status: 'closed' | 'open' | 'snapshot'
  attendance_basis?: 'received' | 'resolved'
  partial?: boolean
  closure_id: string | null
  closed_at: string | null
  team_id: string | null
  team_name: string | null
  csat_goal: number | null
  review_goal: number
  attendances: number
  positive_reviews: number
  negative_reviews: number
  reviews: number
  csat: number | null
  review_percentage: number | null
}

type AttendanceRow = {
  satisfaction_label: string | null
}

function round(value: number) {
  return Math.round(value * 100) / 100
}

function aggregate(rows: AttendanceRow[]) {
  const positive = rows.filter(
    (row) => String(row.satisfaction_label ?? '').toLowerCase() === 'positive',
  ).length
  const negative = rows.filter(
    (row) => String(row.satisfaction_label ?? '').toLowerCase() === 'negative',
  ).length
  const reviews = positive + negative
  const attendances = rows.length

  return {
    attendances,
    positive_reviews: positive,
    negative_reviews: negative,
    reviews,
    csat: reviews > 0 ? round((positive / reviews) * 100) : null,
    review_percentage:
      attendances > 0 ? round((reviews / attendances) * 100) : null,
  }
}

function businessToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

function monthBounds(month: string) {
  const [yearText, monthText] = month.split('-')
  const year = Number(yearText)
  const monthNumber = Number(monthText)

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(monthNumber) ||
    monthNumber < 1 ||
    monthNumber > 12
  ) {
    throw new ApiError(500, 'Competência inválida no histórico.')
  }

  const start = `${year}-${String(monthNumber).padStart(2, '0')}-01`
  const end = new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10)
  return { start, end }
}

function monthLabel(month: string) {
  const [yearText, monthText] = month.split('-')
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, 1))
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function numericOrNull(value: unknown) {
  if (value === null || value === undefined || value === '') return null
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : null
}

async function officialGET(request: Request) {
  return handle(async () => {
    const { environment } = getServerSupabaseConfig()
    if (!isChatProductionEnabled()) {
      throw new ApiError(404, 'Histórico do ClickDesk indisponível neste ambiente.')
    }

    const access = await authorizeClickDeskSessionClient(request)
    const admin = access.admin
    const url = new URL(request.url)
    const requestedAnalystId = url.searchParams.get('analyst_id')?.trim() || null

    if (
      !access.isManagement &&
      requestedAnalystId &&
      requestedAnalystId !== access.chatAnalystId
    ) {
      throw new ApiError(403, 'O analista só pode consultar o próprio histórico.')
    }

    const analystId = access.isManagement
      ? requestedAnalystId
      : access.chatAnalystId

    if (!analystId) {
      throw new ApiError(400, 'Informe analyst_id para consultar o histórico.')
    }

    const analystPromise = admin
      .from('chat_analysts')
      .select('id,name,team_id,csat_goal,active')
      .eq('id', analystId)
      .maybeSingle()

    // Authentication was verified above. Only management can read archived
    // closures through the server-side service client; the client JWT has
    // no direct SELECT permission on this RLS-protected table.
    const closedHistoryPromise = access.isManagement
      ? adminClient()
          .from('integration_closures')
          .select('id,month,team,created_at,payload')
          .eq('channel', 'chat')
          .order('month', { ascending: true })
      : admin.rpc('get_clickdesk_self_closed_history')

    const [analystResult, closedHistoryResult] = await Promise.all([
      analystPromise,
      closedHistoryPromise,
    ])

    if (analystResult.error) {
      throw new ApiError(503, 'Cadastro do analista indisponível.')
    }
    if (!analystResult.data) {
      throw new ApiError(404, 'Analista não encontrado.')
    }
    if (closedHistoryResult.error) {
      throw new ApiError(503, 'Fechamentos oficiais indisponíveis.')
    }

    const officialByMonth = new Map<
      string,
      {
        priority: number
        point: HistoryPoint
      }
    >()

    if (access.isManagement) {
      for (const closure of (closedHistoryResult.data ?? []) as Array<{
        id: string
        month: string
        team: string
        created_at: string
        payload: ClosurePayload | null
      }>) {
        const payload = closure.payload
        if (
          !payload ||
          payload.fonte !== 'clickdesk_persisted' ||
          payload.regras !== 'clickdesk-human-v1'
        ) {
          continue
        }

        const analyst = (payload.analistas ?? []).find(
          (item) => item.analyst_id === analystId,
        )
        if (!analyst) continue

        const month = closure.month
        const priority = closure.team === 'all' ? 2 : 1
        const current = officialByMonth.get(month)
        if (current && current.priority >= priority) continue

        officialByMonth.set(month, {
          priority,
          point: {
            month,
            label: monthLabel(month),
            source: 'official',
            status: 'closed',
            closure_id: closure.id,
            closed_at: closure.created_at,
            team_id: analyst.team_id ?? null,
            team_name: analyst.team_name ?? null,
            csat_goal: numericOrNull(analyst.csat_goal),
            review_goal: numericOrNull(analyst.review_goal) ?? 25,
            attendances: Number(analyst.attendances ?? 0),
            positive_reviews: Number(analyst.positive_reviews ?? 0),
            negative_reviews: Number(analyst.negative_reviews ?? 0),
            reviews: Number(analyst.reviews ?? 0),
            csat: numericOrNull(analyst.csat),
            review_percentage: numericOrNull(analyst.review_percentage),
          },
        })
      }
    } else {
      for (const closed of (Array.isArray(closedHistoryResult.data)
        ? closedHistoryResult.data
        : []) as Array<{
        month: string
        closure_id: string
        closed_at: string
        analyst: ClosureAnalyst
      }>) {
        const analyst = closed.analyst
        const month = closed.month
        officialByMonth.set(month, {
          priority: 2,
          point: {
            month,
            label: monthLabel(month),
            source: 'official',
            status: 'closed',
            closure_id: closed.closure_id,
            closed_at: closed.closed_at,
            team_id: analyst.team_id ?? null,
            team_name: analyst.team_name ?? null,
            csat_goal: numericOrNull(analyst.csat_goal),
            review_goal: numericOrNull(analyst.review_goal) ?? 25,
            attendances: Number(analyst.attendances ?? 0),
            positive_reviews: Number(analyst.positive_reviews ?? 0),
            negative_reviews: Number(analyst.negative_reviews ?? 0),
            reviews: Number(analyst.reviews ?? 0),
            csat: numericOrNull(analyst.csat),
            review_percentage: numericOrNull(analyst.review_percentage),
          },
        })
      }
    }

    const today = businessToday()
    const currentMonth = today.slice(0, 7)
    const cutoff=clickDeskPublicationDay()
    let currentOfficial=false
    const unavailableMonths: string[] = []
    const teamResult = await admin.from('chat_teams').select('id,name').eq('id',analystResult.data.team_id).maybeSingle()
    if (teamResult.error) throw new ApiError(503, 'Equipe do analista indisponível.')

    // Read only full monthly captures, using the same scoped source and neutral adjustments as metrics.
    // No historical refresh requests, invented zero rows, or synthetic closures.
    for (let month = '2026-10'; month < currentMonth; ) {
      const {start,end}=monthBounds(month)
      if (!officialByMonth.has(month)) {
        try {
          const snapshot=await loadOfficialPeriodRows(admin,{start,end,analystId,readOnlySnapshot:true})
          if (snapshot?.rows.length===1 && snapshot.rows[0].analyst_id===analystId && snapshot.rows[0].identity_role==='analyst') {
            const row=snapshot.rows[0]
            officialByMonth.set(month,{priority:1,point:{month,label:monthLabel(month),source:'live',metric_source:snapshot.metricSource,status:'snapshot',attendance_basis:month<'2026-11'?'received':'resolved',partial:false,closure_id:null,closed_at:null,team_id:row.team_id,team_name:row.team_id===analystResult.data.team_id?teamResult.data?.name??null:null,csat_goal:numericOrNull(analystResult.data.csat_goal),review_goal:25,...chatMetricTotals(snapshot.rows)}})
          } else unavailableMonths.push(month)
        } catch { unavailableMonths.push(month) }
      }
      const next=new Date(start+'T00:00:00Z'); next.setUTCMonth(next.getUTCMonth()+1); month=next.toISOString().slice(0,7)
    }

    if (!officialByMonth.has(currentMonth)) {
      const { start } = monthBounds(currentMonth)
      const [liveRowsResult, teamResult,periodRows] = await Promise.all([
        start<=cutoff?readFinalLedger(admin, { start, end: cutoff, analystId }):Promise.resolve([]),
        admin
          .from('chat_teams')
          .select('id,name')
          .eq('id', analystResult.data.team_id)
          .maybeSingle(),
        start<=cutoff?loadOfficialPeriodRows(admin,{start,end:cutoff,analystId}):Promise.resolve(null),
      ])

      if (teamResult.error) {
        throw new ApiError(503, 'Equipe do analista indisponível.')
      }

      currentOfficial=Boolean(periodRows?.rows.length)
      const totals = currentOfficial && periodRows ? chatMetricTotals(periodRows.rows) : aggregate(liveRowsResult)

      officialByMonth.set(currentMonth, {
        priority: 3,
        point: {
          month: currentMonth,
          label: monthLabel(currentMonth),
          source: 'live',
          metric_source:periodRows?.metricSource ?? 'clickdesk_final_ticket_ledger',
          status: 'open',
          attendance_basis:currentMonth<'2026-11'?'received':'resolved',
          partial:true,
          closure_id: null,
          closed_at: null,
          team_id: analystResult.data.team_id,
          team_name: teamResult.data?.name ?? null,
          csat_goal: numericOrNull(analystResult.data.csat_goal),
          review_goal: 25,
          ...totals,
        },
      })
    }

    const points = [...officialByMonth.values()]
      .map((item) => item.point)
      .sort((a, b) => String(a.month).localeCompare(String(b.month)))

    const withDeltas = points.map((point, index) => {
      const candidate = index > 0 ? points[index - 1] : null
      const previous = candidate && monthBounds(candidate.month).end === new Date(Date.parse(monthBounds(point.month).start+'T00:00:00Z')-86400000).toISOString().slice(0,10) && (candidate.month<'2026-11')===(point.month<'2026-11') && !point.partial && !candidate.partial ? candidate : null
      const currentCsat = numericOrNull(point.csat)
      const previousCsat = previous ? numericOrNull(previous.csat) : null
      const currentReview = numericOrNull(point.review_percentage)
      const previousReview = previous ? numericOrNull(previous.review_percentage) : null
      const currentAttendances = Number(point.attendances ?? 0)
      const previousAttendances = previous ? Number(previous.attendances ?? 0) : null

      return {
        ...point,
        delta: {
          csat_pp:
            currentCsat !== null && previousCsat !== null
              ? round(currentCsat - previousCsat)
              : null,
          review_percentage_pp:
            currentReview !== null && previousReview !== null
              ? round(currentReview - previousReview)
              : null,
          attendances:
            previousAttendances !== null
              ? currentAttendances - previousAttendances
              : null,
        },
      }
    })

    return json({
      source: 'clickdesk_history',
      analyst: {
        id: analystResult.data.id,
        name: analystResult.data.name,
        current_team_id: analystResult.data.team_id,
        active: analystResult.data.active,
      },
      current_month: currentMonth,
      points: withDeltas,
      unavailable_months: unavailableMonths,
      official_months: withDeltas.filter((item) => item.source === 'official').length,
      live_month_included: withDeltas.some((item) => item.source === 'live'),
      live_coverage: currentOfficial || (await readLedgerCoverageForAccess(admin, access.isManagement, {start:currentMonth+'-01',end:cutoff})).complete ? 'complete' : 'audit_sample_only',
    })
  })
}

export async function GET(request:Request){if(!isChatProductionEnabled())return Response.json({erro:'Chat oficial ainda não habilitado.'},{status:404});return officialGET(request)}
