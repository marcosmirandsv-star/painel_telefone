import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {ApiError,authorizeClickDeskSessionClient,handle,json} from '@/lib/chat-integration-server'
import {getServerSupabaseConfig} from '@/lib/runtime-environment'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'
export const runtime='nodejs'
async function officialGET(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Revisão disponível somente em homologação.')
 const access=await authorizeClickDeskSessionClient(request),params=new URL(request.url).searchParams
 const start=params.get('start')||'',end=params.get('end')||'',requested=params.get('analyst_id'),team=params.get('team_id')
 if(!/^20\d{2}-\d{2}-\d{2}$/.test(start)||!/^20\d{2}-\d{2}-\d{2}$/.test(end)||!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(end))||end<start||(Date.parse(end)-Date.parse(start))/86400000>93)throw new ApiError(400,'Período inválido.')
 const uuid=/^[a-f0-9-]{36}$/i
 if(requested&&!uuid.test(requested)||team&&!uuid.test(team))throw new ApiError(400,'Filtro inválido.')
 if(!access.isManagement&&requested&&requested!==access.chatAnalystId)throw new ApiError(403,'Consulta restrita aos próprios tickets.')
 if(!access.isManagement&&!access.chatAnalystId)throw new ApiError(403,'Perfil sem vínculo individual.')
 const analyst=access.isManagement?requested:access.chatAnalystId
 const patternStart=new Date(Date.parse(end+'T12:00:00Z')-13*86400000).toISOString().slice(0,10)
 const managementAdmin=access.isManagement?productionReadAdmin():null
 const rows:Record<string,unknown>[]=[]
 let decisionHistoryUnavailable=false
 let reviewDataUnavailable=false
 for(let offset=0;offset<10000;offset+=500){
  let query=access.admin.from('clickdesk_official_period_votes').select('ticket_id,ticket_number,analyst_id,team_id,occurred_date,original_label,source_hash').eq('original_label','Neutro').eq('period_start',start).eq('period_end',end).order('ticket_id')
  if(analyst)query=query.eq('analyst_id',analyst)
  if(access.isManagement&&team)query=query.eq('team_id',team)
  const result=await query.range(offset,offset+499)
  if(result.error)throw new ApiError(503,'Não foi possível consultar os neutros.')
  rows.push(...(result.data??[]))
  if((result.data?.length??0)<500)break
  if(offset===9500)throw new ApiError(503,'Consulta excedeu a paginação segura.')
 }
 for(let offset=0;offset<rows.length;offset+=500){
  const batch=rows.slice(offset,offset+500)
  const ids=batch.map(row=>String(row.ticket_id))
  const [reviews,decisions]=await Promise.all([
   access.admin.from('clickdesk_neutral_reviews').select('ticket_id,cause,status,attempts,analysis,exclusion_eligible,source_hash,transcript_hash,lease_token,reviewed_at,error_code').in('ticket_id',ids),
   managementAdmin?managementAdmin.from('clickdesk_neutral_management_decisions').select('id,ticket_id,source_hash,decision,reason,reviewer_id,created_at').in('ticket_id',ids).order('id',{ascending:false}).limit(5000):Promise.resolve({data:[],error:null}),
  ])
  if(reviews.error){reviewDataUnavailable=true;console.error('neutral_reviews_read_failed',reviews.error.code)}
  if(decisions.error){decisionHistoryUnavailable=true;console.error('neutral_decision_history_read_failed',decisions.error.code)}
  const histories=new Map<string,typeof decisions.data>()
  for(const entry of decisions.data??[])histories.set(entry.ticket_id,[...(histories.get(entry.ticket_id)??[]),entry])
  const reviewerIds=[...new Set((decisions.data??[]).map(entry=>entry.reviewer_id))]
  const reviewers=reviewerIds.length&&managementAdmin?await managementAdmin.from('profiles').select('id,full_name').in('id',reviewerIds):{data:[],error:null}
  if(reviewers.error){decisionHistoryUnavailable=true;console.error('neutral_decision_reviewers_read_failed',reviewers.error.code)}
  const reviewerNames=new Map((reviewers.data??[]).map(person=>[person.id,person.full_name]))
  for(const row of batch){
   row.review=(reviews.data??[]).find(review=>review.ticket_id===row.ticket_id)??null
   const history=(histories.get(String(row.ticket_id))??[]).filter(entry=>entry.source_hash===row.source_hash)
   row.latest_decision=history[0]??null
   row.decision_count=history.length
   row.reviewer_name=history[0]?reviewerNames.get(history[0].reviewer_id)||'Gestão':null
  }
 }
 const [people,teams]=await Promise.all([
  access.admin.from('chat_analysts').select('id,name,team_id'),
  access.admin.from('chat_teams').select('id,name'),
 ])
 if(people.error||teams.error)throw new ApiError(503,'Cadastros do Chat indisponíveis.')
 const names=new Map((people.data??[]).map(person=>[person.id,person.name]))
 const teamNames=new Map((teams.data??[]).map(team=>[team.id,team.name]))
 const ownersTeam=new Map((people.data??[]).map(person=>[person.id,person.team_id]))
 const mapped=rows.map(row=>{
  const nested=Array.isArray(row.review)?row.review[0]:row.review
  const review=(nested&&typeof nested==='object'?nested:{}) as Record<string,unknown>
  const analysis=(review.analysis&&typeof review.analysis==='object'?review.analysis:{}) as Record<string,unknown>
  const fresh=review.source_hash===row.source_hash
  const verified=fresh&&review.status==='verified'
  return {ticket_id:row.ticket_id,ticket_number:row.ticket_number,analyst_id:row.analyst_id,analyst_name:names.get(String(row.analyst_id))??'Analista',team_name:teamNames.get(ownersTeam.get(String(row.analyst_id))??'')??'Equipe não identificada',date:String(row.occurred_date),source_hash:row.source_hash,
   cause:verified?review.cause:'inconclusive',status:reviewDataUnavailable?'unavailable':fresh?review.status:'pending',
   excluded:verified&&review.exclusion_eligible===true,
   explanation:fresh&&typeof analysis.explanation==='string'?analysis.explanation:
    fresh&&typeof analysis.management_reason==='string'?analysis.management_reason:'Aguardando revisão da conversa.',
   gaps:fresh&&Array.isArray(analysis.gaps)?analysis.gaps:[],cx_observations:fresh&&analysis.cx_observations&&typeof analysis.cx_observations==='object'?analysis.cx_observations:null,
   can_decide:access.isManagement&&!decisionHistoryUnavailable&&!reviewDataUnavailable&&(!nested||(fresh&&['pending','needs_review','verified','technical_failure'].includes(String(review.status))&&review.lease_token==null)),
   can_exclude:access.isManagement&&!decisionHistoryUnavailable&&!reviewDataUnavailable&&fresh&&Boolean(review.analysis)&&Boolean(review.transcript_hash)&&['needs_review','verified'].includes(String(review.status)),
   management_decision:fresh&&row.latest_decision?(row.latest_decision as {decision:string}).decision:null,
   management_reason:fresh&&row.latest_decision?(row.latest_decision as {reason:string}).reason:null,
   management_reviewed_at:fresh&&row.latest_decision?(row.latest_decision as {created_at:string}).created_at:null,
   management_reviewer:fresh?row.reviewer_name:null,
   management_history_count:fresh?row.decision_count:0,
   evidence:fresh&&Array.isArray(analysis.evidence_quotes)?analysis.evidence_quotes:[],
   pattern:fresh&&analysis.pattern_supported===true?String(analysis.pattern):'none',reviewed_at:fresh?review.reviewed_at:null}
 })
 const selected=mapped
 const completed=selected.filter(row=>row.status==='verified'||row.status==='needs_review')
 const inconclusive=completed.filter(row=>row.status==='needs_review')
 const technical=selected.filter(row=>row.status==='technical_failure').length
 const alerts:Array<{kind:string;message:string;tickets:unknown[]}>=[]
 if(access.isManagement){
  if(reviewDataUnavailable)alerts.push({kind:'review_data_unavailable',message:'Votos oficiais disponíveis, mas os pareceres não puderam ser consultados. Estados de revisão e exclusões não confirmados; novas decisões bloqueadas.',tickets:[]})
  if(decisionHistoryUnavailable)alerts.push({kind:'decision_history_unavailable',message:'Histórico de decisões indisponível. Os neutros permanecem visíveis, mas novas decisões estão bloqueadas até a conferência do histórico.',tickets:[]})
  const corrections=await access.admin.rpc('get_clickdesk_event_correction_summary')
  // A indisponibilidade de uma conferência auxiliar não deve ocultar os votos oficiais.
  if(corrections.error)alerts.push({kind:'source_check_unavailable',message:'A conferência auxiliar de movimentações está indisponível. Os tickets oficiais permanecem visíveis; confira a fonte antes de finalizar os pareceres.',tickets:[]})
  else if(Number(corrections.data?.historical_changes)>0)alerts.push({kind:'historical_change',message:corrections.data.historical_changes+' movimentação(ões) posteriores foram registradas na base nos últimos 14 dias. Os dias publicados foram preservados e precisam de conferência.',tickets:[]})

  if(inconclusive.length>=5||(completed.length>=5&&inconclusive.length/completed.length>=.2))alerts.push({kind:'inconclusive_volume',message:`${inconclusive.length} de ${completed.length} análises concluídas precisam de revisão da causa.`,tickets:inconclusive.map(row=>row.ticket_number)})
  const groups=new Map<string,typeof mapped>()
  for(const row of mapped.filter(row=>row.date>=patternStart&&row.status==='needs_review'&&row.pattern!=='none')){const key=row.analyst_id+'|'+row.pattern;groups.set(key,[...(groups.get(key)??[]),row])}
  for(const group of groups.values())if(group.length>=3)alerts.push({kind:'possible_human_pattern',message:`${group[0].analyst_name}: ${group.length} casos inconclusivos com um sinal semelhante nos últimos 14 dias. É uma pista para investigar, não falha comprovada.`,tickets:group.map(row=>row.ticket_number)})
  if(technical)alerts.push({kind:'source_or_service_failure',message:`${technical} conversa(s) aguardam recuperação ou nova tentativa técnica. Não são conclusões sobre atendimento.`,tickets:selected.filter(row=>row.status==='technical_failure').map(row=>row.ticket_number)})
 }
 return json({period:{start,end},items:selected,alerts,summary:{total:selected.length,human:selected.filter(row=>['human','mixed'].includes(String(row.cause))).length,external:selected.filter(row=>['system','other_external'].includes(String(row.cause))).length,pending:selected.filter(row=>row.status!=='verified').length,excluded:selected.filter(row=>row.excluded).length}})
})}

export async function GET(request:Request){if(!isChatProductionEnabled())return Response.json({erro:'Chat oficial ainda não habilitado.'},{status:404});return officialGET(request)}
