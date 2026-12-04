import {ApiError,authorizeClickDeskSessionClient,handle,json} from '@/lib/chat-integration-server'
import {isChatProductionEnabled} from '@/lib/chat-production-gate'

export const runtime='nodejs'

export async function POST(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Revisão indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(!access.isManagement)throw new ApiError(403,'Decisão reservada à gestão.')
 const input=await request.json().catch(()=>null)
 if(!input||typeof input!=='object'||Array.isArray(input))throw new ApiError(400,'Decisão inválida.')
 const {ticket_id,source_hash,decision,reason}=input as Record<string,unknown>
 if(typeof ticket_id!=='string'||!/^\d{1,20}$/.test(ticket_id)||typeof source_hash!=='string'||!/^[a-f0-9]{64}$/i.test(source_hash)
  ||!['exclude_system','exclude_external','retain'].includes(String(decision))||typeof reason!=='string'||reason.trim().length<30||reason.length>2000)throw new ApiError(400,'Informe a decisão e uma justificativa de 30 a 2000 caracteres.')
 const user=await access.admin.auth.getUser(request.headers.get('authorization')?.replace(/^Bearer /i,''))
 if(user.error||!user.data.user)throw new ApiError(401,'Sessão inválida.')
 const result=await access.admin.rpc('decide_clickdesk_neutral',{p_ticket:ticket_id,p_source_hash:source_hash,p_reviewer:user.data.user.id,p_decision:decision,p_reason:reason.trim()})
 if(result.error){console.error('neutral_decision_rpc_failed',result.error.code);throw new ApiError(503,'Não foi possível registrar a decisão.')}
 if(result.data!==true)throw new ApiError(409,'Ticket alterado ou ainda sem parecer revisável. Atualize a auditoria.')
 const persisted=await access.admin.from('clickdesk_neutral_management_decisions').select('decision').eq('ticket_id',ticket_id).eq('source_hash',source_hash).order('id',{ascending:false}).limit(1).maybeSingle()
 if(persisted.error||persisted.data?.decision!==decision){console.error('neutral_decision_confirmation_failed',persisted.error?.code??'decision_mismatch');throw new ApiError(503,'Não foi possível confirmar a gravação. Atualize a auditoria antes de tentar novamente.')}
 return json({saved:true,ticket_id,decision})
})}
