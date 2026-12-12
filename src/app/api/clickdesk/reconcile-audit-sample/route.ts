import { isCxCron } from '@/lib/cx360-diagnostics-server'
import { productionReadAdmin, readTicketHistory } from '@/lib/clickdesk-final-owner-server'
import { finalHumanTicket, object, text, normalize, apprentice } from '@/lib/clickdesk-final-owner'
import { isReconcileAuditTicket } from '@/lib/clickdesk-reconcile-audit-scope'
import { createBoundedAuditReader } from '@/lib/clickdesk-reconcile-audit-guard'

import { auditDepartmentJourney, auditOwnerJourney } from '@/lib/clickdesk-reconcile-journey'
import { matchOfficialRating, proveAuditClosure } from '@/lib/clickdesk-reconcile-closure'

export const runtime = 'nodejs'
export const maxDuration = 180
// Compare all returned detail fields, independent of object key ordering.
function canonical(value:unknown):string {
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
  if(value!==null&&typeof value==='object'){
    const row=object(value)
    return '{'+Object.keys(row).sort().map(k=>JSON.stringify(k)+':'+canonical(row[k])).join(',')+'}'
  }
  return JSON.stringify(value)??'null'
}
const reply = (body: unknown, status = 200) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}})

export async function POST(request: Request) {
  if (!isCxCron(request)) return reply({error:'unauthorized'},401)
  if (process.env.VERCEL_ENV !== 'production' || process.env.RECONCILE_AUDIT_SAMPLE_ENABLED !== 'true') return reply({error:'disabled'},403)
  let input: Record<string,unknown>
  try { input=object(await request.json()) } catch { return reply({error:'invalid_input'},400) }
  if (Object.keys(input).length!==1 || !isReconcileAuditTicket(input.ticket_id)) return reply({error:'invalid_scope'},400)
  const id=input.ticket_id
  const key=process.env.CLICKDESK_API_KEY?.trim(), account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
  if(!key || !account) return reply({error:'source_unavailable'},503)
  const admin=productionReadAdmin()
  const roster=await admin.from('chat_analysts').select('id,name,team_id,active').eq('active',true)
  if(roster.error) return reply({error:'roster_unavailable'},503)
  const official=await admin.from('clickdesk_official_period_votes')
    .select('rated_at,original_label,source_owner_key')
    .eq('period_start','2026-11-01').eq('period_end','2026-11-30').eq('ticket_id',id)
  if(official.error || !official.data?.length) return reply({error:'official_vote_unavailable'},503)
  const admission=await admin.rpc('admit_reconcile_audit_sample',{p_ticket:id})
  const cutoff=typeof admission.data==='string'?Date.parse(admission.data):NaN
  if(admission.error || !Number.isFinite(cutoff)) return reply({error:'not_admitted'},409)
  let status='stopped'
  let result: Record<string,unknown>={reason:'history_read_failed'}
  let rateLimited=false
  try {
    const deadline=Math.min(cutoff,Date.now()+120000)
    const abort=new AbortController()
    const get=createBoundedAuditReader(id,async path=>{
      const remaining=deadline-Date.now()
      if(remaining<=0) throw Error('deadline')
      const response=await fetch('https://api.desk.click.app/api/v1'+path,{
        method:'GET',redirect:'error',cache:'no-store',
        headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},
        signal:AbortSignal.any([abort.signal,AbortSignal.timeout(Math.min(12000,remaining))])
      })
      if(!response.ok){if(response.status===429)rateLimited=true;abort.abort();throw Error(response.status===429?'source_rate_limited':'source_http_error')}
      const raw=await response.text()
      try{return JSON.parse(raw)}catch{return raw}
    })
    const evidence=await readTicketHistory(id,get).catch(error=>{abort.abort();throw error})
    const latestRaw=object(await get('/tickets/'+id))
    const latest=object(latestRaw.ticket||latestRaw.data||latestRaw)
    const version=Date.parse(text(evidence.ticket.updated_at))
    const stability={ticket_id_matches:text(latest.id)===id,version_present:Number.isFinite(version),version_matches:Number.isFinite(version) && version===Date.parse(text(latest.updated_at)),detail_matches:canonical(evidence.ticket)===canonical(latest),deadline_met:Date.now()<deadline}
    const stable=Object.values(stability).every(Boolean)
    const people=(roster.data??[]).map(p=>({id:text(p.id),name:text(p.name),team_id:text(p.team_id)}))
    const closure=proveAuditClosure(evidence.ticket,evidence.events,evidence.complete && stable)
    const closingPeople=closure.verified && closure.kind==='human_candidate'?people.filter(p=>normalize(p.name)===normalize(closure.actorName)&&!apprentice(p.name)):[]
    const beforeRating=closure.verified?evidence.messages.filter(m=>{const row=object(m);const at=Date.parse(text(row.created_at||row.timestamp));return Number.isFinite(at)&&at>Date.parse(closure.cycleStartedAt)&&at<=Date.parse(closure.closedAt)}):[]
    const candidate=finalHumanTicket(id,beforeRating,evidence.events,evidence.ticket,people,evidence.complete && stable && closure.verified)
    const journey=auditOwnerJourney(evidence.events,closure.verified?closure.closedAt:'',evidence.complete && stable)
    const departments=auditDepartmentJourney(evidence.events,closure.verified?closure.closedAt:'',evidence.complete && stable)
    const humanMatch=closure.verified && closingPeople.length===1
    const contributionMatchesCloser=humanMatch && candidate.confirmed && candidate.analyst_id===closingPeople[0].id && !!candidate.occurred_at && closure.verified && Date.parse(candidate.occurred_at)<=Date.parse(closure.closedAt)
    // Candidate is not proof of closure actor. Do not persist transcripts or customer content.
    const officialRatingMatches=matchOfficialRating(evidence.ticket.satisfaction,official.data)
    result={history_complete:evidence.complete && stable && Date.now()<deadline,version_verified:stable,history_diagnostics:evidence.diagnostics,stability_diagnostics:stability,message_count:evidence.messages.length,event_count:evidence.events.length,
      official_vote_count:official.data.length,official_rating_matches:officialRatingMatches,
      candidate_analyst_id:candidate.analyst_id,candidate_message_id:candidate.message_id,
      candidate_message_at:candidate.occurred_at,candidate_reason:candidate.reason,
      rating_timestamp_warning:candidate.rating_timestamp_warning,
      rating_at:text(object(evidence.ticket.satisfaction).rated_at || object(evidence.ticket.satisfaction).created_at)||null,
      closure_actor_verified:humanMatch || (closure.verified && closure.kind==='ai'),closure_kind:humanMatch?'human':closure.verified && closure.kind==='ai'?'ai':'inconclusive',closure_reason:closure.reason,
      cycle_started_at:closure.verified?closure.cycleStartedAt:null,reopening_count:closure.verified?closure.reopeningCount:null,closure_event_id:closure.verified?closure.eventId:null,closure_at:closure.verified?closure.closedAt:null,
      closing_analyst_id:humanMatch?closingPeople[0].id:null,
      contribution_matches_closer:contributionMatchesCloser,
      distinct_human_contributor:humanMatch && candidate.confirmed && candidate.analyst_id!==closingPeople[0].id,
      transfer_verified:journey.verified && journey.transferCount>0,owner_chain_verified:journey.verified,owner_chain_reason:journey.reason,transfer_count:journey.transferCount,owner_event_ids:journey.eventIds,definitively_reconciled:false}
    result.department_chain_verified=departments.verified
    result.department_chain_reason=departments.reason
    result.department_transition_count=departments.transitionCount
    result.department_event_ids=departments.eventIds
    status=evidence.complete && stable && Date.now()<deadline?'done':'stopped'
  } catch(error) { result={reason:rateLimited || error instanceof Error && error.message==='source_rate_limited'?'source_rate_limited':'history_read_failed'} }
  const saved=await admin.rpc('finish_reconcile_audit_sample',{p_ticket:id,p_status:status,p_result:result})
  if(saved.error || saved.data!==true) return reply({error:'settlement_failed'},503)
  return reply({ticket_id:id,status,result},status==='done'?200:422)
}
