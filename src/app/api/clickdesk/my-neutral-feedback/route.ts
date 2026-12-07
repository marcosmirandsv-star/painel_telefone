import {ApiError,authorizeClickDeskSessionClient,handle,json} from '@/lib/chat-integration-server'
import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'

export const runtime='nodejs'
const validDate=(value:string)=>/^20\d{2}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{}
const safeText=(value:unknown)=>typeof value==='string'?value:''
export async function GET(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Consulta indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(access.isManagement||!access.chatAnalystId)throw new ApiError(403,'Consulta exclusiva do acesso individual.')
 const params=new URL(request.url).searchParams
 for(const key of params.keys())if(!['start','end','ticket_id'].includes(key)||params.getAll(key).length!==1)throw new ApiError(400,'Parâmetro inválido.')
 const start=params.get('start')||'',end=params.get('end')||'',ticket=params.get('ticket_id')||''
 if(!validDate(start)||!validDate(end)||end<start||Date.parse(end)-Date.parse(start)>31*86400000||!/^\d{1,20}$/.test(ticket))throw new ApiError(400,'Consulta inválida.')
 // Establish ownership with the session-scoped client BEFORE any service-role read.
 const vote=await access.admin.from('clickdesk_official_period_votes').select('ticket_id,analyst_id,source_hash,original_label')
  .eq('period_start',start).eq('period_end',end).eq('ticket_id',ticket).eq('analyst_id',access.chatAnalystId).eq('original_label','Neutro').maybeSingle()
 if(vote.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!vote.data||vote.data.analyst_id!==access.chatAnalystId||vote.data.ticket_id!==ticket||vote.data.original_label!=='Neutro'||!/^[a-f0-9]{64}$/i.test(vote.data.source_hash))throw new ApiError(404,'Avaliação não encontrada neste período.')
 const hash=vote.data.source_hash
 const admin=productionReadAdmin()
 // Recheck the CURRENT rating, not only a historical snapshot.
 const current=await admin.from('clickdesk_event_ratings').select('ticket_id,analyst_id,source_hash,original_label')
  .eq('ticket_id',ticket).eq('analyst_id',access.chatAnalystId).eq('source_hash',hash).eq('original_label','Neutro').maybeSingle()
 if(current.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!current.data||current.data.ticket_id!==ticket||current.data.analyst_id!==access.chatAnalystId||current.data.source_hash!==hash||current.data.original_label!=='Neutro')return json({available:false})
 const decision=await admin.from('clickdesk_neutral_management_decisions').select('decision,reason,created_at')
  .eq('ticket_id',ticket).eq('source_hash',hash).order('id',{ascending:false}).limit(1).maybeSingle()
 if(decision.error)throw new ApiError(503,'Orientação indisponível.')
 if(!decision.data?.created_at)return json({available:false})
 const [saved,review]=await Promise.all([
  admin.from('clickdesk_neutral_audit_reports').select('report,finished_at').eq('ticket_id',ticket).eq('source_hash',hash).eq('status','completed').lte('finished_at',decision.data.created_at).order('id',{ascending:false}).limit(1).maybeSingle(),
  admin.from('clickdesk_neutral_reviews').select('status,exclusion_eligible,analyst_id,source_hash').eq('ticket_id',ticket).eq('analyst_id',access.chatAnalystId).eq('source_hash',hash).maybeSingle(),
 ])
 if(saved.error||review.error)throw new ApiError(503,'Orientação indisponível.')
 const decisionKind=decision.data.decision
 const excluded=decisionKind==='exclude_system'||decisionKind==='exclude_external'||decisionKind==='exclude_mixed'
 if((!excluded&&decisionKind!=='retain')||review.data?.status!=='verified'||review.data.analyst_id!==access.chatAnalystId||review.data.source_hash!==hash||review.data.exclusion_eligible!==excluded)return json({available:false})
 // The actual registered justification is shared with this ticket's owner, not
 // the AI's suggested justification, reviewer identity, private notes or history.
 const management={decision:decisionKind,reason:safeText(decision.data.reason),decided_at:decision.data.created_at}
 let analysis=null
 if(saved.data?.report){
  const report=record(saved.data.report),classification=record(report.classification),responsibilities=record(report.responsibilities)
  const actions=Array.isArray(report.actions)?report.actions.map(record).filter(row=>safeText(row.owner).trim().toLowerCase()==='analista').map(row=>safeText(row.action)).filter(Boolean):[]
  const evidence=Array.isArray(report.evidence)?report.evidence.map(record).map(row=>({quote:safeText(row.quote),interpretation:safeText(row.interpretation)})).filter(row=>row.quote):[]
  analysis={context:safeText(report.context),primary_cause:safeText(classification.primary_cause),analyst_responsibility:safeText(responsibilities.analyst),competencies:safeText(report.competencies),actions,evidence,final_opinion:safeText(report.final_opinion)}
 }
 return json({available:true,analysis,management,excluded})
})}
