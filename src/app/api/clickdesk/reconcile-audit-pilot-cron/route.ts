import {isCxCron} from '@/lib/cx360-diagnostics-server'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'
import {POST as executeAudit} from '../reconcile-audit-sample/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 180

const ID = '1081635'
const OPEN = Date.parse('2026-12-04T02:20:00Z')
const CLOSE = Date.parse('2026-12-04T02:50:00Z')
const response = (body: unknown, status: number) => Response.json(body, {
  status, headers: {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},
})

/** Vercel Cron supplies CRON_SECRET in Authorization. No secret is serialized. */
export async function GET(request: Request) {
  if (!isCxCron(request)) return response({error:'unauthorized'},401)
  if (new URL(request.url).search) return response({error:'invalid_query'},400)
  if (process.env.VERCEL_ENV !== 'production' ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://qmetbydkepfdgfqkdkai.supabase.co')
    return response({error:'production_only'},403)
  if (Date.now() < OPEN || Date.now() >= CLOSE)
    return response({status:'outside_window'},403)
  const secret = process.env.CRON_SECRET
  if (!secret) return response({error:'configuration_unavailable'},503)
  // Existing executor performs the atomic SQL admission and all source reads.
  // Construct the internal Request in memory, exactly as the Vision 360 cron.
  const admin = productionReadAdmin()
  let outcome: Response
  try {
    outcome = await executeAudit(new Request('https://painel-telefone.vercel.app/api/clickdesk/reconcile-audit-sample',{
      method:'POST', headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},
      body:JSON.stringify({ticket_id:ID}),
    }))
  } catch {
    outcome = response({error:'executor_failed'},503)
  }
  // Closing the gate is idempotent. SQL also closes it after settlement.
  const closed=await admin.from('reconcile_audit_sample_control')
      .update({enabled:false}).eq('singleton',true).select('enabled').single()
  if (closed.error || closed.data?.enabled !== false) {
    console.error('reconcile_audit_pilot_gate_close_failed')
    return response({error:'gate_close_unconfirmed'},503)
  }
  return outcome
}
