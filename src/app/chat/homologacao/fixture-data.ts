// Fixture-only adapter. Never accesses a network, real account, database, or AI.
// This file belongs ONLY to the disposable test branch.
import type {supabase as realSupabase} from '@/lib/supabase'
import {chatTimeRange as actualRange,type ChatTimeMode} from '@/lib/chat-time-filter'
export const FIXTURE_NOW=new Date('2026-12-02T19:25:00Z')
export const FIXTURE_TODAY='2026-12-02'
export const ANALYST={id:'00000000-0000-4000-8000-000000000901',name:'Analista fictício',team_id:'00000000-0000-4000-8000-000000000902',active:true,csat_goal:90,photo_url:null}
export const TEAM={id:ANALYST.team_id,name:'Equipe de demonstração',legacy_name:null,manager_name:null,active:true}
export const chatTimeRange=(month:string,mode:ChatTimeMode,reference:string,now=FIXTURE_NOW)=>actualRange(month,mode,reference,now)
const session={data:{session:{access_token:'LOCAL_FIXTURE_NOT_A_REAL_CREDENTIAL'}}}
export const supabase={auth:{getSession:async()=>session}} as unknown as typeof realSupabase
type Rating='positive'|'negative'|null
type Ticket={ticket_id:string;date:string;occurred_at:string;area:string;satisfaction_label:Rating;original_label:string;journey_status:string;timestamp_source:string}
const days=Array.from({length:32},(_,i)=>i<30?'2026-11-'+String(i+1).padStart(2,'0'):'2026-12-'+String(i-29).padStart(2,'0'))
const tickets:Ticket[]=days.flatMap((date,i)=>{
 const weekend=[0,6].includes(new Date(date+'T12:00:00Z').getUTCDay())
 const volume=i>=30?12+(i-30)*2:weekend?0:10+i%5
 return Array.from({length:volume},(_,j)=>{
  const label=j%4!==0?'Sem avaliação':j===8&&i%5===0?'Neutro':j===8&&i%7===0?'Ruim':'Bom'
  return {ticket_id:'SIM-'+date.replaceAll('-','')+'-'+String(j+1).padStart(2,'0'),date,occurred_at:date+'T'+String(12+Math.floor(j/3)).padStart(2,'0')+':'+String((j%3)*15).padStart(2,'0')+':00Z',area:'Suporte - Fiscal (simulação)',satisfaction_label:label==='Bom'?'positive':label==='Sem avaliação'?null:'negative',original_label:label,journey_status:'closed',timestamp_source:'fixture'}
 })
})
export const fixtureTickets=tickets
const round=(x:number)=>Math.round(x*100)/100
function total(items:Ticket[]){
 const p=items.filter(x=>x.satisfaction_label==='positive').length,n=items.filter(x=>x.satisfaction_label==='negative').length,neutrals=items.filter(x=>x.original_label==='Neutro').length,external=items.filter(x=>x.original_label==='Neutro'&&x.date==='2026-11-06').length
 return {attendances:items.length,positive_reviews:p,negative_reviews:n,reviews:p+n,csat:p+n-external?round(100*p/(p+n-external)):null,csat_original:p+n?round(100*p/(p+n)):null,excluded_neutrals:external,neutral_human:0,neutral_external:external,neutral_pending:neutrals-external,review_percentage:items.length?round(100*(p+n)/items.length):null}
}
function range(start:string,end:string){return tickets.filter(x=>x.date>=start&&x.date<=end)}
const status='complete' as const
export function metrics(start:string,end:string){
 const rows=range(start,end),summary=total(rows),daily=days.filter(d=>d>=start&&d<=end).map(date=>({date,...total(rows.filter(x=>x.date===date))}))
 const today=total(rows.filter(x=>x.date===FIXTURE_TODAY)),average=Math.round(summary.attendances*.9),csat=summary.csat!==null&&summary.csat>=90,review=summary.review_percentage!==null&&summary.review_percentage>=25,volume=summary.attendances>=average&&summary.attendances>0,eligible=csat&&review&&volume
 const row={...summary,analyst_id:ANALYST.id,assignee_name:ANALYST.name,team_id:TEAM.id,area:'ERP/Fiscal · simulação',daily,today}
 return {source:'clickdesk_official_period_metrics',publication:{mode:'intraday',available_through:FIXTURE_TODAY,daily_available:true},period:{start,end,business_time_zone:'America/Sao_Paulo'},reconciliation:{captured_at:FIXTURE_NOW.toISOString(),pending_count:0,pending:[],coverage:status,coverage_complete:true},accumulated:summary,performance_accumulated:summary,by_analyst:[row],daily,performance_daily:daily,today:{date:FIXTURE_TODAY,included_in_period:start<=FIXTURE_TODAY&&end>=FIXTURE_TODAY,...today},self_podium_context:{team_average_attendances:average,team_analysts_with_data:7,position:summary.attendances?eligible?2:5:null,total_ranked:7,eligible,criteria:{csat_min:90,review_min:25,volume_min:average,csat_met:csat,review_met:review,volume_met:volume,completed:Number(csat)+Number(review)+Number(volume)}},latest_sync:{finished_at:FIXTURE_NOW.toISOString()},sync_schedule:{interval_minutes:30,window_brt:'00:00-23:30',next_sync_at:'2026-12-02T19:30:00Z'},date_basis:{sources:{resolved:summary.attendances},status:'validated',note:'Somente dados fictícios.'}}
}
function history(){return {points:[['2026-11','Novembro de 2026','2026-11-30'],['2026-12','Dezembro de 2026',FIXTURE_TODAY]].map(([month,label,end])=>({...total(range(month+'-01',end)),month,label,source:month==='2026-11'?'official':'live',status:month==='2026-11'?'closed':'open',metric_source:'clickdesk_official_period_metrics',closure_id:null,closed_at:null,team_id:TEAM.id,team_name:TEAM.name,csat_goal:90,review_goal:25,delta:{csat_pp:null,review_percentage_pp:null,attendances:null}}))}}
const covered=(x:Ticket)=>Number(x.ticket_id.slice(-2))<=5
function analysis(t:Ticket){
 const n='Amostra fictícia para homologação; não representa uma avaliação real.'
 return {available:true,ticket_id:t.ticket_id,analyst_id:ANALYST.id,occurred_date:t.date,area:t.area,satisfaction_label:t.satisfaction_label,validation_status:'pending',model:'SIMULAÇÃO — sem IA',cached:true,analyzed_at:FIXTURE_NOW.toISOString(),transcript_characters_analyzed:120,analysis:{initial_sentiment:'neutral',final_sentiment:'positive',primary_cause:{category:'unclear',summary:n,confidence:'low'},human_influence:{classification:'neutral',summary:n,confidence:'low'},controllability:{classification:'unclear',summary:n},coaching_signal:{available:false,summary:n},analyst_takeaway:{kind:'maintain',summary:'Confirmar a compreensão da orientação antes de encerrar.',confidence:'medium'},evidence_summary:['Cliente fictício: consegui concluir o procedimento.'],limitations:[n],cx_coaching:{negative_rating_hypothesis:n,customer_experience_impact:n,observable_analyst_behavior:'Orientou e pediu a confirmação do resultado.',practice_to_improve:'Confirmar o resultado do procedimento.',suggested_phrase:'Conseguiu concluir o procedimento?',verification_check:'Verificar a confirmação do cliente.',attribution_caution:n,evidence_confidence:'low',source:'generated'}}}
}
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}})
export const fixtureFetch:typeof fetch=async(input,init)=>{
 if(typeof input!=='string'||!input.startsWith('/api/clickdesk/')||(init?.method??'GET').toUpperCase()!=='GET')return json({erro:'Bloqueado: a homologação não acessa serviços externos.'},403)
 const u=new URL(input,'https://fixture.invalid'),p=u.searchParams,start=p.get('start')??'2026-11-01',end=p.get('end')??FIXTURE_TODAY,id=p.get('ticket_id'),date=p.get('date'),rows=range(start,end)
 if(p.has('analyst_id')&&p.get('analyst_id')!==ANALYST.id)return json({erro:'Somente analista fictício.'},403)
 switch(u.pathname){
 case '/api/clickdesk/metrics':return json(metrics(start,end))
 case '/api/clickdesk/history':return json(history())
 case '/api/clickdesk/ticket-coverage':{const x=rows.filter(covered);return json({confirmed_count:x.length,days:days.filter(d=>d>=start&&d<=end&&x.some(t=>t.date===d)).map(date=>({date,confirmed_count:x.filter(t=>t.date===date).length}))})}
 case '/api/clickdesk/tickets':return json({date,analyst_id:ANALYST.id,tickets:tickets.filter(t=>t.date===date&&covered(t))})
 case '/api/clickdesk/qualitative':{const t=tickets.find(t=>t.ticket_id===id&&t.satisfaction_label);return t?json(analysis(t)):json({available:false,message:'Leitura fictícia ainda indisponível.'},404)}
 case '/api/clickdesk/my-reviews':{
  if(id){const t=rows.find(t=>t.ticket_id===id&&t.satisfaction_label);return t?json({transcript:'SIMULAÇÃO: Cliente pediu orientação fiscal.\nAnalista explicou o procedimento e pediu confirmação.\nCliente confirmou o resultado.'}):json({erro:'Ticket fictício fora do intervalo.'},404)}
  const summary=total(rows);return json({totals:{total:summary.reviews,positive:summary.positive_reviews,negative:summary.negative_reviews},items:rows.filter(t=>t.satisfaction_label).map(t=>({ticket_id:t.ticket_id,ticket_number:t.ticket_id,rated_at:t.occurred_at,sentiment:t.satisfaction_label,original_label:t.original_label,can_analyze:covered(t),analysis_available:covered(t)&&Number(t.ticket_id.slice(-2))===1,analysis_status:'pending'}))})
 }
 case '/api/clickdesk/neutral-reviews':{
  const neutral=rows.filter(t=>t.original_label==='Neutro'),ext=neutral.filter(t=>t.date==='2026-11-06').length
  return json({summary:{total:neutral.length,human:0,external:ext,pending:neutral.length-ext,excluded:ext},alerts:[],items:neutral.map(t=>({ticket_id:t.ticket_id,ticket_number:t.ticket_id,analyst_name:ANALYST.name,date:t.date,cause:t.date==='2026-11-06'?'other_external':'inconclusive',status:t.date==='2026-11-06'?'verified':'needs_review',excluded:t.date==='2026-11-06',explanation:'Exemplo fictício para testar a apresentação da auditoria.',evidence:['Evidência simulada; não é conversa real.']}))})
 }
 default:return json({erro:'Rota bloqueada no ambiente fictício.'},403)
 }
}
