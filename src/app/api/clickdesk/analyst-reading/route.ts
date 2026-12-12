import {ApiError,authorizeClickDeskSessionClient,handle,json} from '@/lib/chat-integration-server'
import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'
import {loadNeutralAuditSource} from '@/lib/neutral-audit-source-server'
import {hashTranscript,buildAuditRequest,validateAudit} from '@/lib/neutral-intelligent-audit'
import {requestNeutralAuditModel} from '@/lib/neutral-audit-provider'
import {preparePilotEvidence} from '@/lib/vision360-activation/evidence'
import {generateProfessionalReading} from '@/lib/vision360-activation/professional-feedback'
import {onDemandRating,runAnalystOnDemand,retryableProviderError} from '@/lib/analyst-on-demand'
import {verifyAnalystDirectSource} from '@/lib/analyst-direct-source-server'

export const runtime='nodejs'
export const maxDuration=300
const date=(v:unknown):v is string=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v

export async function GET(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Análise indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(access.isManagement||!access.chatAnalystId)throw new ApiError(403,'Acesso exclusivo do analista.')
 const params=new URL(request.url).searchParams,ticket=params.get('ticket_id'),start=params.get('start'),end=params.get('end')
 if([...params.keys()].some(k=>!['ticket_id','start','end'].includes(k)||params.getAll(k).length!==1)||!ticket||!/^\d{1,20}$/.test(ticket)||!date(start)||!date(end)||end<start||Date.parse(end)-Date.parse(start)>31*86400000)throw new ApiError(400,'Solicitação inválida.')
 const vote=await access.admin.from('clickdesk_official_period_votes').select('ticket_id,analyst_id,team_id,source_hash,original_label,rated_at,sentiment').eq('ticket_id',ticket).eq('analyst_id',access.chatAnalystId).eq('period_start',start).eq('period_end',end).maybeSingle()
 if(vote.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!vote.data||!onDemandRating(vote.data.original_label))throw new ApiError(404,'Avaliação não encontrada.')
 const admin=productionReadAdmin(),[rating,reading,ledger,pending]=await Promise.all([
  admin.from('clickdesk_event_ratings').select('source_hash,analyst_id,team_id,original_label,rated_at,sentiment').eq('ticket_id',ticket).maybeSingle(),
  admin.from('clickdesk_analyst_readings').select('status,result').eq('ticket_id',ticket).eq('source_hash',vote.data.source_hash).eq('analyst_id',access.chatAnalystId).maybeSingle(),
  admin.from('clickdesk_final_ticket_ledger').select('analyst_id,rating_timestamp_warning').eq('ticket_id',ticket).maybeSingle(),
  admin.from('clickdesk_final_ticket_pending').select('ticket_id,reason').eq('ticket_id',ticket).maybeSingle(),
 ])
 if(rating.error||reading.error||ledger.error||pending.error)throw new ApiError(503,'Análise indisponível.')
 if(!rating.data||rating.data.analyst_id!==access.chatAnalystId||rating.data.team_id!==vote.data.team_id||rating.data.source_hash!==vote.data.source_hash||rating.data.original_label!==vote.data.original_label||rating.data.sentiment!==vote.data.sentiment||rating.data.rated_at!==vote.data.rated_at||(pending.data&&!(pending.data.reason==='rated_attribution_unverified'&&!ledger.data&&onDemandRating(vote.data.original_label)!=='neutral'))||ledger.data&&(ledger.data.analyst_id!==access.chatAnalystId||ledger.data.rating_timestamp_warning!==false))return json({status:'unverified'})
 if(!ledger.data&&reading.data?.status==='completed'){
  const roster=await admin.from('chat_analysts').select('id,name,team_id,active')
  if(roster.error)throw new ApiError(503,'Cadastro de analistas indisponível.')
  const verified=await verifyAnalystDirectSource(vote.data,(roster.data??[]).filter(p=>p.active===true).map(p=>({id:p.id,name:p.name,team_id:p.team_id})))
  if(!verified.ok||pending.data&&!verified.historicalCycle)return json({status:'unverified'})
 }
 return reading.data?.status==='completed'?json({status:'available',analysis:reading.data.result}):json({status:reading.data?.status??'unavailable'})
})}

export async function POST(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Análise indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(access.isManagement||!access.chatAnalystId)throw new ApiError(403,'Acesso exclusivo do analista.')
 const body=await request.json().catch(()=>null)
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!['ticket_id','start','end'].includes(k)))throw new ApiError(400,'Solicitação inválida.')
 const {ticket_id:ticket,start,end}=body
 if(typeof ticket!=='string'||!/^\d{1,20}$/.test(ticket)||!date(start)||!date(end)||end<start||Date.parse(end)-Date.parse(start)>31*86400000)throw new ApiError(400,'Solicitação inválida.')
 const vote=await access.admin.from('clickdesk_official_period_votes').select('ticket_id,analyst_id,team_id,original_label,source_hash,rated_at,sentiment')
  .eq('ticket_id',ticket).eq('analyst_id',access.chatAnalystId).eq('period_start',start).eq('period_end',end).maybeSingle()
 if(vote.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!vote.data||vote.data.analyst_id!==access.chatAnalystId||!onDemandRating(vote.data.original_label)||!/^[a-f0-9]{64}$/.test(vote.data.source_hash))throw new ApiError(404,'Avaliação não encontrada.')
 const admin=productionReadAdmin(),v=vote.data
 const [rating,ledger,pending,person,existing]=await Promise.all([
  admin.from('clickdesk_event_ratings').select('analyst_id,team_id,original_label,source_hash,rated_at,sentiment').eq('ticket_id',ticket).maybeSingle(),
  admin.from('clickdesk_final_ticket_ledger').select('analyst_id,team_id,satisfaction_label,rating_timestamp_warning').eq('ticket_id',ticket).maybeSingle(),
  admin.from('clickdesk_final_ticket_pending').select('ticket_id,reason').eq('ticket_id',ticket).maybeSingle(),
  admin.from('chat_analysts').select('name').eq('id',access.chatAnalystId).maybeSingle(),
  admin.from('clickdesk_analyst_readings').select('status,result').eq('ticket_id',ticket).eq('source_hash',v.source_hash).eq('analyst_id',access.chatAnalystId).maybeSingle(),
 ])
 if(rating.error||ledger.error||pending.error||person.error||existing.error)throw new ApiError(503,'Não foi possível verificar o atendimento.')
 const r=rating.data,l=ledger.data
 if(!r||(pending.data&&!(pending.data.reason==='rated_attribution_unverified'&&!l&&onDemandRating(v.original_label)!=='neutral'))||r.analyst_id!==v.analyst_id||r.team_id!==v.team_id||r.source_hash!==v.source_hash||r.original_label!==v.original_label||r.rated_at!==v.rated_at||r.sentiment!==v.sentiment||!person.data?.name||l&&(l.analyst_id!==v.analyst_id||l.team_id!==v.team_id||l.satisfaction_label!==v.sentiment||l.rating_timestamp_warning!==false)){console.info('analyst_reading_guard',{ticket_id:ticket,stage:'database_evidence'});throw new ApiError(409,'Autoria ou avaliação em conferência.')}
 const verifySource=async()=>{
  const roster=await admin.from('chat_analysts').select('id,name,team_id,active')
  if(roster.error)throw new ApiError(503,'Cadastro de analistas indisponível.')
  const people=(roster.data??[]).filter(p=>p.active===true).map(p=>({id:p.id,name:p.name,team_id:p.team_id}))
  const proof=await verifyAnalystDirectSource(v,people)
  if(!proof.ok||pending.data&&!proof.historicalCycle){const reason=!proof.ok&&/^[a-z_]{1,60}$/.test(proof.reason)?proof.reason:'historical_cycle_unverified';console.info('analyst_reading_guard',{ticket_id:ticket,stage:'source_evidence',reason});throw new ApiError(409,'Autoria ou avaliação em conferência.')}
  return proof
 }
 const kind=onDemandRating(v.original_label)!
 const directProof=!l||kind!=='neutral'?await verifySource():null
 if(directProof&&!l){
  const verified=directProof,p=verified.proof
  const saved=await admin.from('clickdesk_analyst_direct_evidence').upsert({ticket_id:ticket,source_hash:v.source_hash,analyst_id:v.analyst_id,team_id:v.team_id,original_label:v.original_label,sentiment:v.sentiment,rated_at:v.rated_at,source_version:p.sourceVersion,last_message_id:verified.owner.message_id,last_public_at:p.lastMessageAt,exact_rated_at:p.cutoff,closed_at:p.closedAt,historical_cycle:verified.historicalCycle===true,verified_until:new Date(Date.now()+300000).toISOString()},{onConflict:'ticket_id,source_hash'})
  if(saved.error)throw new ApiError(503,'Não foi possível confirmar a autoria.')
 }
 if(onDemandRating(v.original_label)==='neutral'){
  const saved=await admin.from('clickdesk_neutral_audit_reports').select('report').eq('ticket_id',ticket).eq('source_hash',v.source_hash).eq('status','completed').order('id',{ascending:false}).limit(1).maybeSingle()
  if(saved.error)throw new ApiError(503,'Análise anterior indisponível.')
  if(saved.data?.report){
   const report=saved.data.report
   return json({status:'available',analysis:{category:'neutral',context:report.context,cause:report.classification?.primary_cause,responsibility:report.responsibilities?.analyst,actions:Array.isArray(report.actions)?report.actions.filter((a:{owner?:string})=>a.owner?.toLocaleLowerCase('pt-BR')==='analista').map((a:{action?:string})=>a.action):[],opinion:report.final_opinion}})
  }
 }
 if(existing.data?.status==='completed')return json({status:'available',analysis:existing.data.result})
 const readSource=async()=>{
  if(kind==='neutral')return loadNeutralAuditSource(ticket)
  try{return (await verifySource()).structuredSource()}catch{throw new ApiError(409,'Conteúdo estruturado da conversa ainda não verificado.')}
 }
 const source=kind!=='neutral'&&directProof?(()=>{try{return directProof.structuredSource()}catch{throw new ApiError(409,'Conteúdo estruturado da conversa ainda não verificado.')}})():await readSource()
 if(!source.referenceComparison.all_reference_messages_equivalent)throw new ApiError(409,'Conversa ainda não verificada.')
 const transcriptHash=hashTranscript(source.transcript)
 try {
 const outcome=await runAnalystOnDemand({
  resolve:async()=>({rating:kind,evidence:source}),
  claim:async()=>{const c=await admin.rpc('claim_analyst_reading',{p_ticket:ticket,p_hash:v.source_hash,p_analyst:access.chatAnalystId,p_transcript_hash:transcriptHash});if(c.error)throw new ApiError(503,'Não foi possível reservar a análise.');return c.data},
  generate:async(evidence,classification)=>{
   const key=process.env.GOOGLE_API_KEY??process.env.GEMINI_API_KEY
   const model=process.env.GEMINI_MODEL??'gemini-3.5-flash-lite'
   if(!key||!/^[a-zA-Z0-9.-]{1,100}$/.test(model))throw Error('provider_unavailable')
   if(classification==='neutral'){
    const response=await requestNeutralAuditModel('https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':generateContent',key,buildAuditRequest({transcript:evidence.transcript,analyst:person.data!.name,ratedAt:v.rated_at}).body)
    const payload=await response.json(),candidate=payload?.candidates?.[0]
    if(candidate?.finishReason!=='STOP')throw Error('provider_incomplete')
    const text=(candidate.content?.parts??[]).filter((p:{thought?:boolean})=>!p.thought).map((p:{text?:string})=>p.text??'').join('')
    const report=validateAudit(JSON.parse(text),evidence.transcript,evidence.messages)
    return {category:'neutral',context:report.context,cause:report.classification.primary_cause,responsibility:report.responsibilities.analyst,actions:report.actions.filter(a=>a.owner.toLocaleLowerCase('pt-BR')==='analista').map(a=>a.action),opinion:report.final_opinion}
   }
   const messages=evidence.messages.map(m=>({id:m.id,created_at:m.createdAt,author:{name:m.author,type:m.authorType},visibility:m.visibility,body:m.text,attachments:[]}))
   const prepared=preparePilotEvidence({messages,ratedAt:v.rated_at,analystName:person.data!.name,historyComplete:true,verifiedExactCutoff:directProof?.proof.cutoff})
   if(!prepared.ready)throw Error('evidence_unavailable')
   return {category:classification,feedback:await generateProfessionalReading(prepared,key,model,fetch,Date.now()+120000,requestNeutralAuditModel)}
  },
  finish:async(token,result)=>{const current=await readSource();if(!current.referenceComparison.all_reference_messages_equivalent||hashTranscript(current.transcript)!==transcriptHash)return false;if(directProof){try{const latest=await verifySource();if(JSON.stringify(latest.proof)!==JSON.stringify(directProof.proof)||latest.owner.message_id!==directProof.owner.message_id)return false}catch{return false}}const saved=await admin.rpc('finish_analyst_reading',{p_ticket:ticket,p_hash:v.source_hash,p_token:token,p_transcript_hash:transcriptHash,p_result:result,p_error:null});return !saved.error&&saved.data===true},
  fail:async(token,errorCode)=>{await admin.rpc('finish_analyst_reading',{p_ticket:ticket,p_hash:v.source_hash,p_token:token,p_transcript_hash:transcriptHash,p_result:null,p_error:errorCode??'terminal'})},
 })
 return json(outcome)
 } catch(error) {
  if(retryableProviderError(error))throw new ApiError(503,'O serviço de IA está temporariamente indisponível. Uma nova tentativa poderá ser feita após cinco minutos; após três tentativas, aguarde 24 horas.')
  throw error
 }
})}
