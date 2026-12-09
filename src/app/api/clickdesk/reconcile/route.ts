import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import { randomUUID } from 'node:crypto'
import { isCxCron } from '@/lib/cx360-diagnostics-server'
import { ApiError, authorizeClickDeskSessionClient, handle, json } from '@/lib/chat-integration-server'
import { productionReadAdmin, readTicketHistory } from '@/lib/clickdesk-final-owner-server'
import { finalHumanTicket, object, text, type FinalTicket, type Person } from '@/lib/clickdesk-final-owner'

import { proveExactRating } from '@/lib/vision360-activation/exact-time.mjs'

export const runtime = 'nodejs'
export const maxDuration = 300

const CLICKDESK_BASE = 'https://api.desk.click.app/api/v1'
const MAX_BATCH = 12
type Candidate = { ticket_id: string; version: string }
type Row = FinalTicket & { source_version: string; conversation_version: string | null }

async function sourceCandidates(cursor: string, limit: number, period: string | null) {
  const {data,error}=await productionReadAdmin().rpc('clickdesk_reconcile_candidate_page',{
    p_cursor:cursor,p_limit:limit,p_period:period,
  })
  if(error || !Array.isArray(data))throw new ApiError(503,'Não foi possível consultar candidatos de reconciliação.')
  const page=data as Candidate[]
  if(page.length>limit+1 || page.some(row=>typeof row.ticket_id!=='string'||typeof row.version!=='string')) {
    throw new ApiError(503,'Página de candidatos inválida.')
  }
  return {selection:page.slice(0,limit),hasMore:page.length>limit}
}

async function sourceCoverage(period: string | null) {
  const {data,error}=await productionReadAdmin().rpc('clickdesk_reconcile_candidate_coverage',{p_period:period})
  const row=Array.isArray(data)?data[0]:null
  if(error || !row)throw new ApiError(503,'Falha ao consultar cobertura de candidatos.')
  const counts=[row.candidate_count,row.confirmed_count,row.pending_count].map(Number)
  if(counts.some(n=>!Number.isSafeInteger(n)||n<0)||counts[1]+counts[2]>counts[0]) {
    throw new ApiError(503,'Contagem de candidatos inválida.')
  }
  return {candidate_count:counts[0],confirmed_count:counts[1],pending_count:counts[2]}
}

async function safeGet(path: string, key: string, account: string, deadline: number): Promise<unknown> {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new Error('audit_deadline')
  const response = await fetch(CLICKDESK_BASE + path, {
    method: 'GET',
    headers: { Authorization:'Bearer ' + key, 'X-Account-Id':account, Accept:'application/json' },
    cache:'no-store',
    signal:AbortSignal.timeout(Math.min(12000,remaining)),
  })
  if (!response.ok) throw new Error('clickdesk_http_' + response.status)
  const raw=await response.text()
  try{return JSON.parse(raw)}catch{
    if(path.endsWith('/transcript'))return raw
    throw Error('source_invalid_json')
  }
}

async function evaluateBatch(
  candidates: Candidate[], people: Person[], key: string, account: string,
): Promise<Row[]> {
  const deadline = Date.now() + 150000
  const results: Row[] = new Array(candidates.length)
  let cursor = 0
  await Promise.all(Array.from({length:4},async() => {
    while(cursor < candidates.length) {
      const index=cursor++
      const candidate=candidates[index]
      try {
        const evidence=await readTicketHistory(candidate.ticket_id,path=>safeGet(path,key,account,deadline))
        const row=finalHumanTicket(candidate.ticket_id,evidence.messages,evidence.events,evidence.ticket,people,evidence.complete)
        // finalHumanTicket is the existing rule for complete public human evidence.
        // Keep a fail-closed transport assertion without adding attribution rules.
        const ownPublicPresent=evidence.messages.some(m=>text(object(m).id)===row.message_id)
        const checked=row.confirmed && (!evidence.complete || !ownPublicPresent)
          ? finalHumanTicket(candidate.ticket_id,[],[],{},people,false) : row
        const updated=Date.parse(text(evidence.ticket.updated_at))
        results[index]={...checked,source_version:candidate.version,
          conversation_version:Number.isFinite(updated)?new Date(updated).toISOString():null}

      } catch(error) {
        const reason=error instanceof Error && (/^clickdesk_http_\d+$/.test(error.message) || error.message==='audit_deadline')
          ? error.message : 'history_read_failed'
        results[index]={
          ticket_id:candidate.ticket_id,analyst_id:null,analyst_name:null,team_id:null,
          occurred_at:null,occurred_date:null,area:null,message_id:null,satisfaction_label:null,
          confirmed:false,reason,rating_timestamp_warning:false,source_version:candidate.version,conversation_version:null,
        }
      }
    }
  }))
  return results
}

type RatedCandidate={ticket_id:string;analyst_id:string;team_id:string;occurred_date:string;rated_at:string;sentiment:'positive'|'negative';original_label:string;source_hash:string}

async function currentRatedBatch(limit:number) {
  const admin=productionReadAdmin()
  const key=process.env.CLICKDESK_API_KEY?.trim(), account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
  if(!key||!account)throw new ApiError(503,'Fonte ClickDesk indisponível.')
  const lease=await admin.rpc('claim_clickdesk_reconciliation_cycle')
  if(lease.error)throw new ApiError(503,'Controle de conciliação indisponível.')
  if(!lease.data){console.info('clickdesk_rated_reconcile',{status:'busy'});return json({status:'busy'})}
  const deadline=Date.now()+150000
  let examined=0,confirmed=0,deferred=0,stop:string|null=null,lastCandidate:string|null=null,dbCode:string|null=null,sourcePath:string|null=null
  const safeCode=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z0-9_]{1,64}$/.test(value)?value:null
  try {
    const candidates=await admin.rpc('current_rated_reconcile_candidates',{p_limit:limit})
    const roster=await admin.from('chat_analysts').select('id,name,team_id,active')
    if(candidates.error||!Array.isArray(candidates.data)||candidates.data.length>limit||roster.error)throw new ApiError(503,'Candidatos ou cadastro indisponíveis.')
    const people:Person[]=(roster.data??[]).filter(p=>p.active===true).map(p=>({id:p.id,name:p.name,team_id:p.team_id}))
    const get=async(path:string)=>{const kind=path.includes('/messages')?'messages':path.includes('/events')?'events':path.endsWith('/transcript')?'transcript':'detail';try{return await safeGet(path,key,account,deadline)}catch(error){sourcePath=kind;throw error}}
    for(const c of candidates.data as RatedCandidate[]){
      if(Date.now()+20000>=deadline){stop='deadline';break}
      if(!/^\d{1,20}$/.test(c.ticket_id)||!(/^[a-f0-9]{64}$/).test(c.source_hash)||!['positive','negative'].includes(c.sentiment))throw new ApiError(503,'Candidato oficial inválido.')
      examined++;lastCandidate=c.ticket_id
      let row:FinalTicket|undefined, proof:ReturnType<typeof proveExactRating>|undefined
      try {
        const history=await readTicketHistory(c.ticket_id,get)
        row=finalHumanTicket(c.ticket_id,history.messages,history.events,history.ticket,people,history.complete)
        if(row.confirmed&&row.analyst_id===c.analyst_id&&row.team_id===c.team_id&&row.occurred_date===c.occurred_date&&row.satisfaction_label===c.sentiment&&!row.rating_timestamp_warning&&row.message_id&&row.occurred_at&&row.analyst_name){
          const raw=object(await get('/tickets/'+encodeURIComponent(c.ticket_id)))
          const last=object(raw.ticket||raw.data||raw)
          // Both details and independently fetched history must agree on the complete message IDs.
          const ids=(messages:unknown)=>Array.isArray(messages)?messages.map(m=>text(object(m).id)).sort():[]
          const sourceIds=ids(history.messages)
          const verified=history.complete&&sourceIds.length>0&&sourceIds.every(Boolean)&&new Set(sourceIds).size===sourceIds.length&&JSON.stringify(ids(history.ticket.messages))===JSON.stringify(sourceIds)&&JSON.stringify(ids(last.messages))===JSON.stringify(sourceIds)
          proof=proveExactRating({ticketId:c.ticket_id,first:history.ticket,last,messages:history.messages,events:history.events,snapshotsVerified:verified,
            context:{analystName:row.analyst_name,ratedAt:new Date(c.rated_at).toISOString(),originalLabel:c.original_label,sentiment:c.sentiment,lastMessageId:row.message_id,lastMessageAt:row.occurred_at,ratingHash:c.source_hash,ledgerMatches:true,allowAdjacentClosureEvent:true}})
        }
      } catch(error){
        stop=error instanceof Error&&/^(clickdesk_http_\d+|source_invalid_json|audit_deadline)$/.test(error.message)?error.message:error instanceof Error&&error.name==='TimeoutError'?'source_timeout':'source_unavailable'
        break
      }
      const payload=proof?.ok&&row?{...row,source_version:'official-rating:'+c.source_hash+':'+proof.sourceVersion+':closure-event:'+proof.closureEventAt,exact_rated_at:proof.cutoff,exact_closed_at:proof.closedAt}:{confirmed:false,reason:safeCode(proof&&!proof.ok?proof.reason:row?.reason)||'rated_attribution_unverified'}
      const saved=await admin.rpc('save_current_rated_reconcile',{p_ticket:c.ticket_id,p_rating_hash:c.source_hash,p_row:payload})
      if(saved.error){stop='persistence_unavailable';dbCode=safeCode(saved.error.code);break}
      if(saved.data===true&&proof?.ok)confirmed++
      else if(saved.data===true){deferred++;console.info('clickdesk_rated_reconcile_deferred',{ticket_id:c.ticket_id,reason:'reason' in payload?payload.reason:'rated_attribution_unverified'})}
      else {stop='candidate_changed';break}
    }
    const outcome={status:stop?'stopped':'done',source:'official_rated_reconcile',examined,confirmed,deferred,stop,csat_changed:false}
    console.info('clickdesk_rated_reconcile',{...outcome,last_candidate:lastCandidate,db_code:dbCode,source_path:sourcePath})
    return json(outcome,stop&&stop!=='deadline'?503:200)
  } finally {
    await admin.from('clickdesk_reconciliation_cycle').update({lease_token:null,lease_until:null}).eq('singleton',true).eq('lease_token',lease.data)
  }
}

async function officialPOST(request: Request) {
  const traceId=randomUUID(), started=Date.now()
  let stage='authorization'
  const response=await handle(async()=>{
    if (!isChatProductionEnabled()) {
      throw new ApiError(404,'Reconciliação disponível somente na homologação.')
    }
    const internal=isCxCron(request)
    let body: Record<string,unknown>
    try { const input:unknown=await request.json(); body=input && typeof input==='object' && !Array.isArray(input)
      ? input as Record<string,unknown> : {} }
    catch { throw new ApiError(400,'Envie JSON de reconciliação.') }
    if(body.rated_only===true){
      if(!internal||process.env.VERCEL_ENV!=='production'||process.env.VERCEL_GIT_COMMIT_REF!=='main'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://qmetbydkepfdgfqkdkai.supabase.co')throw new ApiError(403,'Conciliação automática restrita à produção.')
      if(Object.keys(body).some(key=>!['rated_only','limit','dry_run'].includes(key))||body.dry_run!==false||!Number.isInteger(body.limit)||Number(body.limit)<1||Number(body.limit)>MAX_BATCH)throw new ApiError(400,'Escopo de conciliação inválido.')
      stage='current_rated_batch'
      return currentRatedBatch(Number(body.limit))
    }
    if (Object.keys(body).some(key=>!['cursor','limit','dry_run','period'].includes(key))) {
      throw new ApiError(400,'Parâmetro de reconciliação inválido.')
    }
    const dryRun=body.dry_run !== false
    if (typeof body.dry_run !== 'undefined' && typeof body.dry_run !== 'boolean') {
      throw new ApiError(400,'dry_run deve ser booleano.')
    }
    // Feature previews NÃO podem alterar a base compartilhada da homologação.
    if (!dryRun && process.env.VERCEL_GIT_COMMIT_REF !== 'main') {
      throw new ApiError(403,'Gravação disponível apenas na branch homologacao publicada.')
    }
    const limit=body.limit===undefined ? 6 : Number(body.limit)
    if (!Number.isInteger(limit)||limit<1||limit>MAX_BATCH)throw new ApiError(400,'limit deve ser 1 a 12.')
    const cursor=typeof body.cursor==='string' ? body.cursor : ''
    if (cursor.length>80 || (body.cursor!==undefined && typeof body.cursor!=='string')) {
      throw new ApiError(400,'Cursor inválido.')
    }
    const period=body.period===undefined ? null : body.period
    if(period!==null && (typeof period!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(period))) {
      throw new ApiError(400,'Período inválido; use AAAA-MM.')
    }
    if(internal) {
      if(period!=='2026-11')throw new ApiError(403,'Agendamento restrito ao inventário de Novembro de 2026.')
    } else {
      const access=await authorizeClickDeskSessionClient(request)
      if(!access.isManagement || access.role!=='master')throw new ApiError(403,'Reconciliação exclusiva do Master.')
    }
    const apiKey=process.env.CLICKDESK_API_KEY?.trim(), account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
    if (!apiKey||!account)throw new ApiError(503,'Credenciais de leitura ClickDesk indisponíveis.')
    stage='candidate_discovery'
    const {selection,hasMore}=await sourceCandidates(cursor,limit,period as string|null)
    const admin=productionReadAdmin()
    const roster=await admin.from('chat_analysts').select('id,name,team_id,csat_goal,active')
    if(roster.error)throw new ApiError(503,'Cadastro de analistas indisponível.')
    const people:Person[]=(roster.data??[]).filter(p=>p.active===true).map(p=>({
      id:p.id,name:p.name,team_id:p.team_id,csat_goal:Number(p.csat_goal),
    }))
    stage='ticket_history'
    const evaluated=await evaluateBatch(selection,people,apiKey,account)
    if(!dryRun) {
      stage='version_verification'
      // A current detail read immediately before the write prevents crediting a
      // conversation that changed while its messages/events were being read.
      const deadline=Date.now()+45000
      let index=0
      await Promise.all(Array.from({length:4},async()=>{
        while(index<evaluated.length) {
          const row=evaluated[index++]
          if(!row.confirmed)continue
          let reason:string|null=null
          if(!row.conversation_version)reason='history_version_missing'
          else try {
            const raw=object(await safeGet('/tickets/'+encodeURIComponent(row.ticket_id),apiKey,account,deadline))
            const latest=object(raw.ticket||raw.data||raw)
            const updated=Date.parse(text(latest.updated_at))
            if(text(latest.id)!==row.ticket_id || !Number.isFinite(updated))reason='history_version_missing'
            else if(new Date(updated).toISOString()!==row.conversation_version)reason='history_changed_since_read'
          } catch { reason='history_version_check_failed' }
          if(reason) {
            const pending=finalHumanTicket(row.ticket_id,[],[],{},people,false)
            Object.assign(row,pending,{reason})
          }
        }
      }))
    }
    const confirmed=evaluated.filter(row=>row.confirmed)
    const pending=evaluated.filter(row=>!row.confirmed)
    stage='validation'
    if(confirmed.some(row=>!row.analyst_id||!row.team_id||!row.message_id||!row.occurred_at||!row.occurred_date)) {
      throw new ApiError(422,'Evidência confirmada sem identidade ou mensagem; lote rejeitado.')
    }
    if(!dryRun && selection.length) {
      stage='persist_ledger'
      const confirmedRows=confirmed.map(row=>({
        ticket_id:row.ticket_id,analyst_id:row.analyst_id,team_id:row.team_id,
        last_public_message_id:row.message_id,last_public_at:row.occurred_at,
        occurred_date:row.occurred_date,area:row.area,satisfaction_label:row.satisfaction_label,
        rating_timestamp_warning:row.rating_timestamp_warning,
        evidence_source:'clickdesk_incremental',
        evidence_version:row.source_version,
        verified_at:new Date().toISOString(),updated_at:new Date().toISOString(),
      }))
      if(confirmedRows.length) {
        const write=await admin.from('clickdesk_final_ticket_ledger').upsert(confirmedRows,{onConflict:'ticket_id'})
        if(write.error)throw new ApiError(503,'Falha ao atualizar ledger da homologação.')
      }
      // Pendência prevalece sobre crédito anterior até comprovação da autoria final.
      if(pending.length) {
        const saved=await admin.from('clickdesk_final_ticket_pending').upsert(pending.map(row=>({
          ticket_id:row.ticket_id,reason:row.reason||'history_incomplete',
          evidence_source:'clickdesk_incremental',checked_at:new Date().toISOString(),
        })),{onConflict:'ticket_id'})
        if(saved.error)throw new ApiError(503,'Falha ao registrar pendências da homologação.')
      }
      if(confirmed.length) {
        const clean=await admin.from('clickdesk_final_ticket_pending').delete().in('ticket_id',confirmed.map(r=>r.ticket_id))
        if(clean.error)throw new ApiError(503,'Falha ao liberar pendências anteriormente confirmadas.')
      }
      stage='persist_coverage'
      const coverage=await sourceCoverage(period as string|null)
      const coverageWrite=await admin.from('clickdesk_final_coverage').upsert({
        source_key:period ? 'inventory_reconcile:'+period : 'captured_candidates_reconcile',
        start_date:period ? period+'-01' : '2026-09-01',end_date:new Date().toISOString().slice(0,10),
        ...coverage,
        completeness:'partial',
        verified_at:new Date().toISOString(),
      },{onConflict:'source_key'})
      if(coverageWrite.error)throw new ApiError(503,'Falha ao atualizar cobertura de candidatos.')
    }
    const coverage=await sourceCoverage(period as string|null)
    stage='completed'
    return json({
      trace_id:traceId,mode:dryRun?'dry_run':'persisted_homologation',
      source:period?'period_inventory_candidates':'stored_candidates_only',period,candidate_universe:coverage.candidate_count,
      examined:selection.length,confirmed:confirmed.length,pending:pending.length,
      pending_reasons:pending.reduce<Record<string,number>>((acc,row)=>{
        const reason=row.reason??'unspecified';acc[reason]=(acc[reason]??0)+1;return acc
      },{}),
      next_cursor:selection.at(-1)?.ticket_id??null,
      has_more:hasMore,
      completeness:'partial',
      note:'Um ticket e um último autor humano público confirmado. Não prova descoberta exaustiva do ClickDesk. Nenhum conteúdo de cliente foi retornado.',
    })
  })
  console.info('clickdesk_reconcile_batch',JSON.stringify({
    trace_id:traceId,status:response.status,stage,duration_ms:Date.now()-started,
  }))
  return response
}

export async function POST(request:Request){if(!isChatProductionEnabled())return Response.json({erro:'Chat oficial ainda não habilitado.'},{status:404});return officialPOST(request)}
