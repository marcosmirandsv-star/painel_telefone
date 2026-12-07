import {createClient} from '@supabase/supabase-js'
import {ApiError,authorizeClickDeskSessionClient,handle,json,bearer} from '@/lib/chat-integration-server'
import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'
import {reconcileStructuredAuditTranscript,readStructuredAuditMessages,parseAuditMessages} from '@/lib/neutral-audit-transcript'
import {loadNeutralAuditTranscript as source,loadNeutralAuditSource} from '@/lib/neutral-audit-source-server'
import {requestNeutralAuditModel} from '@/lib/neutral-audit-provider'
import {NEUTRAL_AUDIT_PROMPT_VERSION,auditPrompt,hashTranscript,validateAudit} from '@/lib/neutral-intelligent-audit'

export const runtime='nodejs'
export const maxDuration=300
const idPattern=/^\d{1,20}$/
const hashPattern=/^[a-f0-9]{64}$/i

async function context(request:Request,ticket:unknown,sourceHash:unknown){
 if(!isChatProductionEnabled())throw new ApiError(404,'Auditoria indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(!access.isManagement)throw new ApiError(403,'Auditoria reservada à gestão.')
 if(typeof ticket!=='string'||!idPattern.test(ticket)||typeof sourceHash!=='string'||!hashPattern.test(sourceHash))throw new ApiError(400,'Ticket inválido.')
 const admin=productionReadAdmin()
 const rating=await admin.from('clickdesk_event_ratings').select('ticket_id,analyst_id,source_hash,original_label,sentiment,rated_at').eq('ticket_id',ticket).maybeSingle()
 if(rating.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!rating.data||rating.data.source_hash!==sourceHash||rating.data.original_label!=='Neutro'||rating.data.sentiment!=='negative'
  ||rating.data.rated_at<'2026-12-01T03:00:00Z')throw new ApiError(409,'Avaliação alterada ou anterior a dezembro. Consulte o histórico.')
 const vote=await admin.from('clickdesk_official_period_votes').select('ticket_id,original_label,source_hash,analyst_id')
  .eq('ticket_id',ticket).eq('original_label','Neutro').eq('source_hash',sourceHash).eq('analyst_id',rating.data.analyst_id).gte('period_start','2026-12-01').limit(1).maybeSingle()
 if(vote.error)throw new ApiError(503,'Inventário oficial indisponível.')
 if(!vote.data||vote.data.original_label!=='Neutro'||vote.data.source_hash!==sourceHash||vote.data.analyst_id!==rating.data.analyst_id)
  throw new ApiError(409,'Ticket não consta como neutro na avaliação oficial atual. Atualize a auditoria.')
 const analyst=await admin.from('chat_analysts').select('name').eq('id',rating.data.analyst_id).maybeSingle()
 if(analyst.error||!analyst.data?.name)throw new ApiError(503,'Analista avaliado não identificado.')
 return {admin,rating:rating.data,analyst:analyst.data.name,reviewer:access.userId}
}
async function latest(admin:ReturnType<typeof productionReadAdmin>,ticket:string){
 const rows=await admin.from('clickdesk_neutral_audit_reports').select('id,status,phase,prompt_version,model,report,error_code,transcript_hash,source_hash,started_at,finished_at,requested_by')
  .eq('ticket_id',ticket).order('id',{ascending:false}).limit(12)
 if(rows.error)throw new ApiError(503,'Relatórios indisponíveis.')
 return rows.data??[]
}

// Temporary preview-only master authorization; remove before merging.
async function authorizePreviewPilot(request:Request){
 if(process.env.VERCEL_ENV!=='preview')throw new ApiError(404,'Diagnóstico indisponível.')
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const publicKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if(url!=='https://qmetbydkepfdgfqkdkai.supabase.co'||!publicKey)throw new ApiError(503,'Configuração pública do diagnóstico indisponível.')
  const token=bearer(request,'session')
  const client=createClient(url,publicKey,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:'Bearer '+token}}})
  const {data,error}=await client.auth.getUser(token)
  if(error||!data.user)throw new ApiError(401,'Sessão inválida.')
  const profile=await client.from('profiles').select('role').eq('id',data.user.id).maybeSingle()
  if(profile.error||String(profile.data?.role).toLowerCase()!=='master')throw new ApiError(403,'Diagnóstico reservado ao Master.')

}

export async function GET(request:Request){return handle(async()=>{
 const params=new URL(request.url).searchParams
 if(params.get('vanessa_resolution_diagnostic')==='1'){
  if(params.size!==1)throw new ApiError(400,'Parâmetros inválidos.')
  await authorizePreviewPilot(request)
  const key=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
  if(!key||!account)throw new ApiError(503,'ClickDesk indisponível.')
  const start=Date.parse('2026-12-05T03:00:00Z'),end=Date.parse('2026-12-06T03:00:00Z')
  const deadline=Date.now()+100000
  let calls=0,pages=0,rows=0,hasMore=true,stopReason='page_limit'
  const get=async(path:string)=>{
   if(calls>=40||Date.now()>=deadline)throw Error('diagnostic_limit')
   calls++
   const response=await fetch('https://api.desk.click.app/api/v1'+path,{method:'GET',headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(Math.min(15000,Math.max(1,deadline-Date.now())))})
   if(!response.ok)throw Error('source_http_'+response.status)
   return response.json()
  }
  const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
  const txt=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v):''
  const normalize=(v:unknown)=>txt(v).normalize('NFKC').trim().toLowerCase()
  const person=(v:unknown)=>normalize(v)==='vanessa silva'||normalize(obj(v).name)==='vanessa silva'||normalize(obj(v).full_name)==='vanessa silva'
  const number=(v:unknown)=>/^\d{1,20}$/.test(txt(v))?txt(v):null
  const candidates=new Map<string,{id:string;number:string|null}>()
  const matches:Array<{ticket_id:string;ticket_number:string|null;resolved_at:string;actor:string;status:string}>=[]
  const checked:Array<{ticket_id:string;ticket_number:string|null;events_on_day:number;resolution_candidates:number;confirmed:boolean}>=[]
  try{
   for(let page=1;page<=10;page++){
    const raw=await get('/tickets?inbox=all&view=all&stage=team&sort=id&dir=desc&per_page=500&page='+page)
    const p=obj(raw),data=obj(p.data),list=Array.isArray(raw)?raw:p.tickets??data.tickets??p.data
    if(!Array.isArray(list))throw Error('list_shape_unverified')
    pages++;rows+=list.length
    for(const value of list){
     const t=obj(value),id=number(t.id)
     if(!id)continue
     const created=Date.parse(txt(t.created_at)),updated=Date.parse(txt(t.updated_at))
     if(Number.isFinite(created)&&created>=end||Number.isFinite(updated)&&updated<start)continue
     // Name is only a candidate discovery hint. Actual resolution requires explicit event evidence.
     const related=JSON.stringify(t).toLowerCase().includes('vanessa silva')||[t.owner,t.agent,t.assignee,t.attended_by].some(person)||[t.owner_id,t.agent_id,t.assignee_id,t.attended_id].some(v=>txt(v)==='87')
     if(related)candidates.set(id,{id,number:number(t.number)})
    }
    const last=Number(p.last_page??obj(p.meta).last_page??data.last_page)
    if(Number.isFinite(last)&&last>=1&&page>=last||list.length===0){hasMore=false;stopReason='list_end';break}
   }
   for(const candidate of candidates.values()){
    if(calls>=40||Date.now()>=deadline){stopReason='diagnostic_limit';break}
    const raw=await get('/tickets/'+candidate.id+'/events')
    const p=obj(raw),data=obj(p.data),events=Array.isArray(raw)?raw:p.events??data.events??p.data
    if(!Array.isArray(events))throw Error('event_shape_unverified')
    const onDay=events.map(obj).filter(e=>{const at=Date.parse(txt(e.created_at??e.timestamp));return at>=start&&at<end})
    let resolutions=0,confirmed=false
    for(const e of onDay){
     const target=e.to??e.new??e.new_value, status=normalize(obj(target).name||obj(target).label||target)
     const field=normalize(e.field),type=normalize(e.type??e.event_type??e.action)
     if(!(field==='status'&&['closed','resolved','resolvido','fechado','encerrado'].includes(status)||['resolved','ticket_resolved','closed','ticket_closed'].includes(type)))continue
     resolutions++
     const actor=e.actor??e.user??e.agent??e.author
     const actorConfirmed=person(actor)||person(e.actor_name)||person(e.user_name)||person(e.author_name)
     if(!actorConfirmed)continue
     matches.push({ticket_id:candidate.id,ticket_number:candidate.number,resolved_at:new Date(Date.parse(txt(e.created_at??e.timestamp))).toISOString(),actor:'Vanessa Silva',status:status||type})
     confirmed=true
    }
    checked.push({ticket_id:candidate.id,ticket_number:candidate.number,events_on_day:onDay.length,resolution_candidates:resolutions,confirmed})
   }
  }catch(e){
   const code=e instanceof Error?e.message:'unknown'
   stopReason=/^(source_http_\d{3}|diagnostic_limit|list_shape_unverified|event_shape_unverified)$/.test(code)?code:'source_unavailable'
  }
  const unique=[...new Map(matches.map(m=>[m.ticket_id,m])).values()]
  return json({analyst:'Vanessa Silva',date:'2026-12-05',official_resolved:3,verified:unique.length,tickets:unique,
   candidates:checked,candidate_count:candidates.size,pages_scanned:pages,records_scanned:rows,requests:calls,stop_reason:stopReason,list_has_more:hasMore,
   global_completeness_proven:false,notes:'Busca limitada por registros recentes e indícios de autoria. Não considera proprietário atual como prova; evento de resolução explícito exigido. Sem gravações ou IA.',writes:0,model_calls:0})
 }
 if(params.get('source_diagnostic')==='1'){
  if(process.env.VERCEL_ENV!=='preview'||params.size!==2||params.get('ticket_id')!=='1137819')throw new ApiError(404,'Diagnóstico indisponível.')
  await authorizePreviewPilot(request)
  const key=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
  if(!key||!account)throw new ApiError(503,'ClickDesk indisponível.')
  // Read-only pilot: exercise the same reconciliation used in the audit,
  // returning only aggregate integrity checks, never conversation content.
  const load=async(suffix:string)=>{
   const response=await fetch('https://api.desk.click.app/api/v1/tickets/1137819'+suffix,{headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(25000)})
   if(!response.ok)throw Error('source_http_'+response.status)
   const raw=await response.text()
   try{return JSON.parse(raw)}catch{if(suffix==='/transcript'&&response.headers.get('content-type')?.includes('text/plain'))return raw;throw Error('transcript_shape_unverified')}
  }
  try{
   const [payload,reference]=await Promise.all([load(''),load('/transcript')])
   const structured=readStructuredAuditMessages(payload,'1137819')
   const rendered=reconcileStructuredAuditTranscript(payload,reference,'1137819')
   const parsed=parseAuditMessages(rendered)
   return json({ticket_id:'1137819',integrity:'count_and_render_validated',
    structured_messages:structured.length,unique_message_ids:new Set(structured.map(m=>m.id)).size,
    reference_messages:typeof reference==='string'?parseAuditMessages(reference).length:0,
    rendered_messages:parsed.length,rendered_characters:rendered.length,
    reference_characters:typeof reference==='string'?reference.length:0,
    attachment_count:structured.reduce((n,m)=>n+m.attachmentCount,0),
    chronological:structured.every((m,i)=>i===0||Date.parse(m.createdAt)>=Date.parse(structured[i-1].createdAt)),
    rendered_timestamps_match:parsed.every((m,i)=>m.time===structured[i].time),
    distinct_author_types:new Set(structured.map(m=>m.authorType)).size,
    distinct_visibility_types:new Set(structured.map(m=>m.visibility)).size,
    writes:0,model_calls:0})
  }catch(e){
   const code=e instanceof Error?e.message:'unknown'
   return json({ticket_id:'1137819',integrity:'failed',error:/^(transcript_shape_unverified|transcript_count_mismatch|source_http_\d{3})$/.test(code)?code:'source_unavailable',writes:0,model_calls:0})
  }
 }
 if(params.size!==2&&!(params.size===3&&params.get('status_only')==='1'))throw new ApiError(400,'Parâmetros inválidos.')
 const ticket=params.get('ticket_id'),hash=params.get('source_hash')
 const c=await context(request,ticket,hash)
 if(params.get('status_only')==='1'){
  const history=await latest(c.admin,ticket!)
  return json({processing:history.find(row=>row.status==='processing')??null,latest:history[0]??null})
 }
 const transcript=await source(ticket!)
 const transcriptHash=hashTranscript(transcript)
 const history=await latest(c.admin,ticket!)
 const notes=await c.admin.from('clickdesk_neutral_manual_notes').select('id,observation,evidence,author_id,created_at,report_id').eq('ticket_id',ticket!).eq('source_hash',hash!).order('id',{ascending:false}).limit(30)
 if(notes.error)throw new ApiError(503,'Observações manuais indisponíveis.')
 const cached=history.find(row=>row.status==='completed'&&row.source_hash===hash&&row.transcript_hash===transcriptHash&&row.prompt_version===NEUTRAL_AUDIT_PROMPT_VERSION)
 const processing=history.find(row=>row.status==='processing')
 return json({ticket_id:ticket,analyst:c.analyst,transcript,transcript_hash:transcriptHash,
  report:cached??null,processing:processing?{id:processing.id,phase:processing.phase}:null,
  notes:notes.data??[],history:history.map(row=>({...row,recommendation:row.report&&typeof row.report==='object'?(row.report as {classification?:{recommendation?:string}}).classification?.recommendation:null}))})
})}

export async function POST(request:Request){return handle(async()=>{
 const requestStarted=Date.now()
 const input=await request.json().catch(()=>null)
 if(!input||typeof input!=='object'||Array.isArray(input))throw new ApiError(400,'Solicitação inválida.')
 const {ticket_id,source_hash,reprocess}=input as Record<string,unknown>
 if((input as Record<string,unknown>).mode==='preview_v4_pilot'){
  if(ticket_id!=='1137819'||Object.keys(input).length!==2)throw new ApiError(404,'Piloto indisponível.')
  await authorizePreviewPilot(request)
  // Fixed ticket and official evaluation snapshot confirmed by read-only SQL.
  // No claim/finish RPC, no report persistence, no management decision.
  const {transcript,messages}=await loadNeutralAuditSource('1137819')
  if(messages.length!==84)throw new ApiError(409,'A conversa mudou desde a validação. Piloto não executado.')
  const transcriptHash=hashTranscript(transcript)
  const key=process.env.GOOGLE_API_KEY??process.env.GEMINI_API_KEY
  if(!key)throw new ApiError(503,'Provedor indisponível no preview.')
  const model=process.env.GEMINI_MODEL??'gemini-3.5-flash-lite'
  try{
   // Exactly one provider request per invocation; no automatic retries.
   const response=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',{
    method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:AbortSignal.timeout(90000),
    body:JSON.stringify({contents:[{role:'user',parts:[{text:auditPrompt({transcript,analyst:'João Pedro Santana',ratedAt:'2026-12-04T19:58:00Z'})}]}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:7000}})
   })
   if(!response.ok)throw Error('provider_http_'+response.status)
   const payload=await response.json()
   const candidate=payload?.candidates?.[0]
   if(candidate?.finishReason!=='STOP')throw Error('provider_incomplete')
   const content=(candidate?.content?.parts??[]).filter((part:{thought?:boolean})=>!part.thought).map((part:{text?:string})=>part.text??'').join('')
   const report=validateAudit(JSON.parse(content),transcript,messages)
   if(hashTranscript(await source('1137819'))!==transcriptHash)throw Error('source_changed')
   return json({ticket_id:'1137819',status:'validated',prompt_version:NEUTRAL_AUDIT_PROMPT_VERSION,model,transcript_hash:transcriptHash,message_count:messages.length,writes:0,model_calls:1,report})
  }catch(e){
   const code=e instanceof Error&&/^(provider_http_\d+|provider_incomplete|invalid_recommendation|invalid_responsibility|invalid_evidence|incomplete_report|source_changed)$/.test(e.message)?e.message:'audit_failed'
   return json({ticket_id:'1137819',status:'failed',prompt_version:NEUTRAL_AUDIT_PROMPT_VERSION,error:code,writes:0,model_calls:1})
  }
 }
 if((input as Record<string,unknown>).mode==='manual_note'){
  const note=(input as Record<string,unknown>).observation,evidence=(input as Record<string,unknown>).evidence
  const c=await context(request,ticket_id,source_hash)
  if(typeof note!=='string'||note.trim().length<10||note.length>5000||typeof evidence!=='string'||evidence.length>3000)throw new ApiError(400,'Informe observação de 10 a 5000 caracteres e evidências de até 3000 caracteres.')
  const inserted=await c.admin.from('clickdesk_neutral_manual_notes').insert({ticket_id,source_hash,author_id:c.reviewer,observation:note.trim(),evidence:evidence.trim()}).select('id,created_at').single()
  if(inserted.error)throw new ApiError(503,'Não foi possível registrar as observações.')
  return json({saved:true,note:inserted.data})
 }
 if(reprocess!==undefined&&typeof reprocess!=='boolean')throw new ApiError(400,'Opção inválida.')
 const c=await context(request,ticket_id,source_hash)
 const {transcript,messages}=await loadNeutralAuditSource(ticket_id as string)
 const transcriptHash=hashTranscript(transcript)
 const claim=await c.admin.rpc('claim_clickdesk_neutral_audit',{
  p_ticket:ticket_id,p_source_hash:source_hash,p_transcript_hash:transcriptHash,p_prompt_version:NEUTRAL_AUDIT_PROMPT_VERSION,
  p_reviewer:c.reviewer,p_force:reprocess===true,
 })
 if(claim.error)throw new ApiError(503,'Não foi possível iniciar a auditoria.')
 const state=claim.data?.state,id=claim.data?.id,token=claim.data?.token
 if(state==='cached'||state==='processing')return json({state,id})
 if(state!=='claimed'||!id||!token)throw new ApiError(409,'Auditoria não iniciada. Atualize o ticket.')
 const finish=async(report:unknown,model:string,error:string|null)=>c.admin.rpc('finish_clickdesk_neutral_audit',{
  p_id:id,p_token:token,p_source_hash:source_hash,p_transcript_hash:transcriptHash,p_report:report,p_model:model,p_error:error,
 })
 const phase=async(value:string)=>{
  const result=await c.admin.from('clickdesk_neutral_audit_reports').update({phase:value}).eq('id',id).eq('lease_token',token).eq('status','processing')
  if(result.error)throw Error('progress_unavailable')
 }
 let model=''
 try{
  await phase('participants_identified')
  const key=process.env.GOOGLE_API_KEY??process.env.GEMINI_API_KEY
  if(!key)throw Error('provider_unavailable')
  model=process.env.GEMINI_MODEL??'gemini-3.5-flash-lite'
  await phase('analyzing_evidence')
  const response=await requestNeutralAuditModel(
   'https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',
   key,JSON.stringify({contents:[{role:'user',parts:[{text:auditPrompt({transcript,analyst:c.analyst,ratedAt:c.rating.rated_at})}]}],generationConfig:{responseMimeType:'application/json',maxOutputTokens:7000}}),fetch,Math.min(Date.now()+120000,requestStarted+220000)
  )
  const payload=await response.json()
  const candidate=payload?.candidates?.[0]
  if(candidate?.finishReason!=='STOP')throw Error('provider_incomplete')
  const content=(candidate?.content?.parts??[]).filter((part:{thought?:boolean})=>!part.thought).map((part:{text?:string})=>part.text??'').join('')
  await phase('validating_report')
  const report=validateAudit(JSON.parse(content),transcript,messages)
  if(hashTranscript(await source(ticket_id as string))!==transcriptHash)throw Error('source_changed')
  const saved=await finish(report,model,null)
  if(saved.error||saved.data!==true)throw Error('source_changed')
  return json({state:'completed',id,report})
 }catch(error){
  const code=error instanceof Error&&/^(provider_http_\d+|provider_incomplete|provider_unavailable|invalid_recommendation|invalid_responsibility|invalid_evidence|incomplete_report|source_changed|progress_unavailable)$/.test(error.message)?error.message:'audit_failed'
  await finish(null,model||'unavailable',code)
  throw new ApiError(503,'Auditoria não concluída ('+code+'). A análise manual permanece disponível.')
 }
})}

