import {ApiError,authorizeClickDeskSessionClient,handle,json} from '@/lib/chat-integration-server'
import {isChatProductionEnabled} from '@/lib/chat-production-gate'

import {extractTranscriptText} from '@/lib/clickdesk-qualitative'
import {createHash} from 'node:crypto'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'
export const runtime='nodejs'
export const maxDuration=60

async function verifiedTranscript(ticketId:string){
 const key=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
 if(!key||!account)throw new ApiError(503,'Conversa indisponível para revisão manual.')
 for(const suffix of ['/transcript','']){
  const response=await fetch('https://api.desk.click.app/api/v1/tickets/'+encodeURIComponent(ticketId)+suffix,{
   headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000),
  }).catch(()=>null)
  if(!response?.ok)continue
  const body=await response.text().catch(()=>'')
  let payload:unknown=null
  try{payload=JSON.parse(body)}catch{if(response.headers.get('content-type')?.includes('text/plain'))payload=body}
  const transcript=payload?extractTranscriptText(payload):''
  if(transcript.trim().length>=100)return transcript
 }
 throw new ApiError(503,'O ClickDesk não disponibilizou a conversa para conferir a exclusão. Tente novamente.')
}

export async function POST(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Revisão indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(!access.isManagement)throw new ApiError(403,'Decisão reservada à gestão.')
 const input=await request.json().catch(()=>null)
 if(!input||typeof input!=='object'||Array.isArray(input))throw new ApiError(400,'Decisão inválida.')
 const {ticket_id,source_hash,decision,reason,manual_review_confirmed}=input as Record<string,unknown>
 if(typeof ticket_id!=='string'||!/^\d{1,20}$/.test(ticket_id)||typeof source_hash!=='string'||!/^[a-f0-9]{64}$/i.test(source_hash)
  ||!['exclude_system','exclude_external','exclude_mixed','retain'].includes(String(decision))||typeof reason!=='string'||reason.trim().length<30||reason.length>2000)throw new ApiError(400,'Informe a decisão e uma justificativa de 30 a 2000 caracteres.')
 const admin=productionReadAdmin()
 const rating=await admin.from('clickdesk_event_ratings').select('rated_at,source_hash,original_label,sentiment,analyst_id').eq('ticket_id',ticket_id).maybeSingle()
 if(rating.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!rating.data||rating.data.source_hash!==source_hash||rating.data.original_label!=='Neutro'||rating.data.sentiment!=='negative'||rating.data.rated_at<'2026-12-01T03:00:00Z')throw new ApiError(409,'Competência histórica ou avaliação alterada.')
 const vote=await admin.from('clickdesk_official_period_votes').select('ticket_id').eq('ticket_id',ticket_id).eq('source_hash',source_hash).eq('analyst_id',rating.data.analyst_id).eq('original_label','Neutro').gte('period_start','2026-12-01').limit(1).maybeSingle()
 if(vote.error)throw new ApiError(503,'Voto oficial indisponível.')
 if(!vote.data)throw new ApiError(409,'Voto oficial não confirmado.')
 const result=await admin.rpc('decide_clickdesk_neutral',{p_ticket:ticket_id,p_source_hash:source_hash,p_reviewer:access.userId,p_decision:decision,p_reason:reason.trim()})
 if(result.error){console.error('neutral_decision_rpc_failed',result.error.code);throw new ApiError(503,'Não foi possível registrar a decisão.')}
 if(result.data!==true){
  if(decision==='retain')throw new ApiError(409,'Ticket alterado ou ainda sem parecer revisável. Atualize a auditoria.')
  if(manual_review_confirmed!==true)throw new ApiError(400,'Abra e confirme a leitura integral da conversa antes de excluir a nota.')
  const transcriptHash=createHash('sha256').update(await verifiedTranscript(ticket_id)).digest('hex')
  const manual=await admin.rpc('decide_clickdesk_neutral_manually',{
   p_ticket:ticket_id,p_source_hash:source_hash,p_reviewer:access.userId,p_decision:decision,p_reason:reason.trim(),p_transcript_hash:transcriptHash,
  })
  if(manual.error){console.error('neutral_manual_decision_failed',manual.error.code);throw new ApiError(503,'Não foi possível registrar a revisão manual.')}
  if(manual.data!==true)throw new ApiError(409,'O ticket mudou ou há outra revisão em andamento. Atualize a auditoria.')
 }
 const persisted=await admin.from('clickdesk_neutral_management_decisions').select('decision').eq('ticket_id',ticket_id).eq('source_hash',source_hash).order('id',{ascending:false}).limit(1).maybeSingle()
 if(persisted.error||persisted.data?.decision!==decision){console.error('neutral_decision_confirmation_failed',persisted.error?.code??'decision_mismatch');throw new ApiError(503,'Não foi possível confirmar a gravação. Atualize a auditoria antes de tentar novamente.')}
 return json({saved:true,ticket_id,decision})
})}

export async function GET(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Revisão indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(!access.isManagement)throw new ApiError(403,'Conversa reservada à gestão.')
 const params=new URL(request.url).searchParams
 const ticket=params.get('ticket_id'),hash=params.get('source_hash')
 if(params.size!==2||!ticket||!/^\d{1,20}$/.test(ticket)||!hash||!/^[a-f0-9]{64}$/i.test(hash))throw new ApiError(400,'Ticket inválido.')
 const admin=productionReadAdmin()
 const rating=await admin.from('clickdesk_event_ratings').select('source_hash,original_label,sentiment,rated_at').eq('ticket_id',ticket).maybeSingle()
 if(rating.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!rating.data||rating.data.source_hash!==hash||rating.data.original_label!=='Neutro'||rating.data.sentiment!=='negative'
   ||rating.data.rated_at<'2026-11-01T03:00:00Z')throw new ApiError(404,'Avaliação não encontrada neste período.')
 return json({ticket_id:ticket,transcript:'Texto disponível da conversa. Anexos não são exibidos nesta leitura.\n\n'+await verifiedTranscript(ticket)})
})}

