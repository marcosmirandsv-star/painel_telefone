import {isChatProductionEnabled} from '@/lib/chat-production-gate'
import {ApiError, authorizeClickDeskSessionClient, handle, json} from '@/lib/chat-integration-server'
import {getServerSupabaseConfig} from '@/lib/runtime-environment'
import {conversationFromDetail,conversationFromTranscript,conversationFromVerifiedMessages} from '@/lib/analyst-conversation'
import {readFinalLedger} from '@/lib/clickdesk-ledger-server'
import {productionReadAdmin} from '@/lib/clickdesk-final-owner-server'
import {decodeVerifiedSnapshot} from '@/lib/vision360-activation/verified-snapshot'
import {qualitativeDisplayStatus} from '@/lib/qualitative-display'

export const runtime = 'nodejs'
export const maxDuration = 60

function validDate(value:string) {
  return /^20\d{2}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value
}

async function officialGET(request:Request) {return handle(async()=>{
  if(!isChatProductionEnabled()) throw new ApiError(404,'Chat oficial ainda não habilitado.')
  const access=await authorizeClickDeskSessionClient(request)
  const params=new URL(request.url).searchParams
  for(const key of params.keys()) if(!['start','end','analyst_id','ticket_id'].includes(key)||params.getAll(key).length!==1) throw new ApiError(400,'Parâmetro desconhecido ou repetido.')
  const start=params.get('start')||'',end=params.get('end')||'',requested=params.get('analyst_id')
  if(!validDate(start)||!validDate(end)||end<start||Date.parse(end)-Date.parse(start)>31*86400000) throw new ApiError(400,'Período inválido. Selecione até um mês.')
  if(requested&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(requested)) throw new ApiError(400,'Analista inválido.')
  if(!access.isManagement&&requested&&requested!==access.chatAnalystId) throw new ApiError(403,'Consulta restrita aos próprios tickets.')
  const analystId=access.isManagement?requested:access.chatAnalystId
  if(!analystId) throw new ApiError(403,'Perfil sem vínculo individual.')
  type Item={ticket_id:string;ticket_number:string;rated_at:string;sentiment:string;original_label:string;can_analyze:boolean;analysis_available?:boolean;analysis_status?:string}
  const items:Item[]=[]
  if(start>='2026-10-01') {
    const capture=await access.admin.rpc('get_scoped_clickdesk_official_period_metrics',{p_start:start,p_end:end})
    if(capture.error||!capture.data?.length) throw new ApiError(503,'As avaliações deste intervalo ainda estão em preparação.')
    for(let offset=0;offset<10000;offset+=500) {
      const result=await access.admin.from('clickdesk_official_period_votes')
        .select('ticket_id,ticket_number,rated_at,sentiment,original_label')
        .eq('period_start',start).eq('period_end',end).eq('analyst_id',analystId)
        .order('rated_at',{ascending:false}).order('ticket_id').range(offset,offset+499)
      if(result.error) throw new ApiError(503,'Não foi possível carregar suas avaliações.')
      items.push(...(result.data??[]).map(row=>({...row,can_analyze:false})))
      if((result.data?.length??0)<500)break
      if(offset===9500)throw new ApiError(503,'Consulta excedeu o limite seguro.')
    }
  } else {
    const rows=await readFinalLedger(access.admin,{start,end,analystId})
    items.push(...rows.filter(row=>['positive','negative'].includes(row.satisfaction_label??'')).map(row=>({ticket_id:row.ticket_id,ticket_number:row.ticket_id,rated_at:row.last_public_at,sentiment:row.satisfaction_label!,original_label:row.satisfaction_label==='positive'?'Boa':'Ruim',can_analyze:true})))
  }
  // Keep the same proven-ownership guard as the existing qualitative endpoint.
  for(let offset=0;offset<items.length;offset+=200) {
    const ids=items.slice(offset,offset+200).map(item=>item.ticket_id)
    const [ledger,pending,analyses]=await Promise.all([
      access.admin.from('clickdesk_final_ticket_ledger').select('ticket_id,analyst_id,occurred_date,satisfaction_label').eq('analyst_id',analystId).in('ticket_id',ids),
      access.admin.from('clickdesk_final_ticket_pending').select('ticket_id,reason').in('ticket_id',ids),
      access.admin.from('clickdesk_qualitative_analyses').select('clickdesk_ticket_id,analyst_id,occurred_date,satisfaction_label,analysis,validation_status').eq('analyst_id',analystId).in('clickdesk_ticket_id',ids),
    ])
    if(ledger.error||pending.error||analyses.error)throw new ApiError(503,'Não foi possível conferir a autoria e as leituras dos tickets.')
    const eligible=new Set((ledger.data??[]).map(row=>row.ticket_id)),blocked=new Map((pending.data??[]).map(row=>[row.ticket_id,row.reason]))
    for(const item of items.slice(offset,offset+200)){
      // A current official vote permits requesting verification; the analysis
      // endpoint proves the final author in the source before invoking AI.
      const reason=blocked.get(item.ticket_id)
      const allowHistoricalVerification=reason==='rated_attribution_unverified'&&!eligible.has(item.ticket_id)&&['Bom','Ótimo','Ruim','Péssimo'].includes(item.original_label)
      item.can_analyze=(eligible.has(item.ticket_id)||start>='2026-10-01')&&(!blocked.has(item.ticket_id)||allowHistoricalVerification)
      const identity=ledger.data?.find(row=>row.ticket_id===item.ticket_id),cache=analyses.data?.find(row=>row.clickdesk_ticket_id===item.ticket_id)
      const status=item.can_analyze&&identity?qualitativeDisplayStatus(cache??null,identity):'unavailable'
      item.analysis_available=status==='preliminary'||status==='approved'
      item.analysis_status=status
    }
  }
  const ticketId=params.get('ticket_id')
  if(ticketId) {
    // Never fetch a transcript until this session's exact-period ownership is proven.
    if(!items.some(item=>item.ticket_id===ticketId))throw new ApiError(404,'Ticket não encontrado para este acesso e período.')
    // Serve only a snapshot matching the current vote, ledger ownership and revision.
    const item=items.find(row=>row.ticket_id===ticketId)!
    if(item.can_analyze&&['positive','negative'].includes(item.sentiment)&&start>='2026-10-01'){
      const [ledger,vote,rating,person]=await Promise.all([
        access.admin.from('clickdesk_final_ticket_ledger').select('ticket_id,analyst_id,team_id,occurred_date,satisfaction_label,evidence_version,last_public_message_id,last_public_at,rating_timestamp_warning').eq('ticket_id',ticketId).eq('analyst_id',analystId).maybeSingle(),
        access.admin.from('clickdesk_official_period_votes').select('source_hash,rated_at,analyst_id,team_id,sentiment,original_label').eq('ticket_id',ticketId).eq('period_start',start).eq('period_end',end).eq('analyst_id',analystId).maybeSingle(),
        access.admin.from('clickdesk_event_ratings').select('source_hash,rated_at,analyst_id,team_id,sentiment,original_label').eq('ticket_id',ticketId).eq('analyst_id',analystId).maybeSingle(),
        access.admin.from('chat_analysts').select('name,team_id').eq('id',analystId).maybeSingle()
      ])
      const l=ledger.data,v=vote.data,r=rating.data,p=person.data
      if(!ledger.error&&!vote.error&&!rating.error&&!person.error&&l&&v&&r&&p&&l.rating_timestamp_warning===false&&l.satisfaction_label===item.sentiment&&v.sentiment===item.sentiment&&r.sentiment===item.sentiment&&v.original_label===r.original_label&&v.source_hash===r.source_hash&&Date.parse(v.rated_at)===Date.parse(r.rated_at)&&Date.parse(v.rated_at)===Date.parse(item.rated_at)&&l.team_id===v.team_id&&l.team_id===r.team_id&&l.team_id===p.team_id){
        const snapshot=await access.admin.from('clickdesk_360_verified_conversations').select('*').eq('ticket_id',ticketId).eq('source_hash',v.source_hash).eq('ledger_version',l.evidence_version).gt('expires_at',new Date().toISOString()).maybeSingle()
        if(!snapshot.error&&snapshot.data){
          const s=snapshot.data
          try{
            const evidence=decodeVerifiedSnapshot(s,{analystName:p.name,ratedAt:v.rated_at,area:null,ledgerMatches:true,exact:{cutoff:s.exact_rated_at,closedAt:s.closed_at,sourceVersion:s.source_version,lastMessageId:l.last_public_message_id,lastMessageAt:l.last_public_at,ratingHash:v.source_hash,originalLabel:v.original_label,sentiment:v.sentiment}},l.evidence_version)
            return json({ticket_id:ticketId,messages:conversationFromVerifiedMessages(evidence.prepared.messages),source:'structured',notice:'Cópia textual verificada preservada até a avaliação. Horários de Brasília. Dados sensíveis mascarados; notas internas, anexos e outros canais não fazem parte desta cópia.'})
          }catch{/* Invalid or stale snapshot is never displayed. Keep the existing authorized source fallback. */}
        }
      }
    }
    const apiKey=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
    if(!apiKey||!account)throw new ApiError(503,'Conversa temporariamente indisponível.')
    const readConversationSource=async(suffix:string)=>{
      const response=await fetch('https://api.desk.click.app/api/v1/tickets/'+encodeURIComponent(ticketId)+suffix,{
        headers:{Authorization:'Bearer '+apiKey,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(20000),
      }).catch(()=>null)
      if(!response?.ok)return null
      const source=await response.text().catch(()=> '')
      if(!source.trim())return null
      try{return JSON.parse(source) as unknown}catch{return suffix==='/transcript'&&response.headers.get('content-type')?.includes('text/plain')?source:null}
    }
    const detail=await readConversationSource('')
    let messages=conversationFromDetail(detail,ticketId)
    let source:'structured'|'formatted'='structured'
    if(!messages){
      messages=conversationFromTranscript(await readConversationSource('/transcript'))
      source='formatted'
    }
    if(!messages?.length)throw new ApiError(503,'O ClickDesk não disponibilizou texto estruturável desta conversa agora. Tente novamente mais tarde.')
    return json({ticket_id:ticketId,messages,source,notice:source==='structured'?'Horários de Brasília. Anexos não são exibidos nesta leitura.':'Horários e nomes conforme transcrição da fonte; papéis dos participantes não confirmados. Anexos não são exibidos.'})
  }
  return json({items,totals:{total:items.length,positive:items.filter(item=>item.sentiment==='positive').length,negative:items.filter(item=>item.sentiment==='negative').length}})
})}

export async function GET(request:Request){if(!isChatProductionEnabled())return Response.json({erro:'Chat oficial ainda não habilitado.'},{status:404});return officialGET(request)}


// Opening a ticket may prioritize an existing pending job; it cannot invoke a model or create work.
export async function POST(request:Request){return handle(async()=>{
 if(!isChatProductionEnabled())throw new ApiError(404,'Chat oficial ainda não habilitado.')
 const config=getServerSupabaseConfig()
 if(config.environment!=='producao'||config.url!=='https://qmetbydkepfdgfqkdkai.supabase.co'||process.env.VERCEL_ENV!=='production')throw new ApiError(403,'Disponível apenas em produção.')
 const access=await authorizeClickDeskSessionClient(request)
 if(access.isManagement||!access.chatAnalystId)throw new ApiError(403,'Solicitação exclusiva do acesso individual.')
 const body=await request.json().catch(()=>null)
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==3||Object.keys(body).some(k=>!['start','end','ticket_id'].includes(k)))throw new ApiError(400,'Solicitação inválida.')
 const {start,end,ticket_id}=body
 if(typeof start!=='string'||typeof end!=='string'||typeof ticket_id!=='string'||!validDate(start)||!validDate(end)||end<start||Date.parse(end)-Date.parse(start)>31*86400000||!/^\d{1,20}$/.test(ticket_id))throw new ApiError(400,'Solicitação inválida.')
 const vote=await access.admin.from('clickdesk_official_period_votes').select('ticket_id,analyst_id,source_hash,original_label').eq('period_start',start).eq('period_end',end).eq('ticket_id',ticket_id).eq('analyst_id',access.chatAnalystId).maybeSingle()
 if(vote.error)throw new ApiError(503,'Avaliação indisponível.')
 if(!vote.data||vote.data.ticket_id!==ticket_id||vote.data.analyst_id!==access.chatAnalystId||!['Bom','Ótimo','Ruim','Péssimo'].includes(vote.data.original_label)||!/^[a-f0-9]{64}$/.test(vote.data.source_hash))throw new ApiError(404,'Avaliação não encontrada.')
 // The privileged RPC revalidates the current official vote, ownership and work state.
 const result=await productionReadAdmin().rpc('prioritize_own_vision360_ticket',{p_ticket:ticket_id,p_analyst:access.chatAnalystId,p_start:start,p_end:end,p_hash:vote.data.source_hash})
 if(result.error)throw new ApiError(503,'Prioridade indisponível.')
 return json({status:['prioritized','processing','available'].includes(result.data)?result.data:'awaiting_evidence'})
})}
