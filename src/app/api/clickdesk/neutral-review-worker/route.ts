import {isCxCron} from '@/lib/cx360-diagnostics-server'
import {adminClient} from '@/lib/integration-server'
import {runPilot} from '@/lib/neutral-pilot/pilot-runner'

export const runtime='nodejs'
export const maxDuration=300
export const dynamic='force-dynamic'

// One November neutral per call. Classification is recorded; no automatic CSAT exclusion.
export async function POST(request:Request){
 const headers={'Cache-Control':'no-store'}
 if(!isCxCron(request))return Response.json({error:'unauthorized'},{status:401,headers})
 if(process.env.VERCEL_ENV!=='production'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://qmetbydkepfdgfqkdkai.supabase.co')return Response.json({error:'production_only'},{status:403,headers})
 const admin=adminClient()
 const claim=await admin.rpc('claim_clickdesk_neutral_november',{p_limit:1})
 if(claim.error)return Response.json({error:'claim_unavailable'},{status:503,headers})
 const work=claim.data?.[0]
 if(!work)return Response.json({processed:0},{headers})
 const id=String(work.ticket_id),lease=String(work.lease_token)
 try{
  const [rating,analyst]=await Promise.all([
   admin.from('clickdesk_event_ratings').select('rated_at,source_hash,original_label,sentiment,analyst_id').eq('ticket_id',id).single(),
   admin.from('chat_analysts').select('name').eq('id',work.analyst_id).single(),
  ])
  if(rating.error||analyst.error||!rating.data||!analyst.data||rating.data.source_hash!==work.source_hash||rating.data.analyst_id!==work.analyst_id||rating.data.original_label!=='Neutro'||rating.data.sentiment!=='negative')throw Error('source_changed')
  const result=await runPilot({env:process.env,specs:[{id,analystName:analyst.data.name,ratedAt:rating.data.rated_at}]})
  const outcome=result.results[0] as Record<string,unknown>
  if(outcome.status==='technical_failure')throw Error(String(outcome.error_code??'analysis_unavailable'))
  const analysis=outcome.status==='diagnostic'&&outcome.analysis&&typeof outcome.analysis==='object'
   ?outcome.analysis as Record<string,unknown>:{}
  const safe=outcome.status==='diagnostic' ? {
   ...analysis,exclusion_eligible:false,
   evidence_quotes:Array.isArray(analysis.evidences)?analysis.evidences.map(value=>String((value as {quote?:unknown}).quote??'')):[],
   evidence_status:'complete',
  } : {
   cause:'inconclusive',confidence:'low',human_contribution:null,
   exclusion_eligible:false,two_pass_agreement:false,explanation:'Histórico incompleto ou alterado durante a leitura; conferir o ticket e as partes não verificadas antes de decidir.',
   evidence_quotes:[],gaps:outcome.gaps,evidence_status:'incomplete',returned_records:outcome.returned_records,
  }
  const version=typeof outcome.conversation_version==='string'&&Number.isFinite(Date.parse(outcome.conversation_version))?outcome.conversation_version:null
  const finished=await admin.rpc('finish_clickdesk_neutral_review',{p_ticket:id,p_lease:lease,p_hash:outcome.transcript_hash??null,p_conversation_version:version,p_analysis:safe,p_model:typeof outcome.model==='string'?outcome.model:'source-check'})
  if(finished.error||finished.data!==true)throw Error('source_changed_during_review')
  return Response.json({processed:1,ticket_id:id,status:safe.cause==='inconclusive'?'needs_review':'verified',cause:safe.cause,excluded:false,gaps:outcome.status==='gap'?outcome.gaps:[]},{headers})
 }catch(error){
  const code=error instanceof Error&&/^(source_changed|source_changed_during_review|source_http_\d+|provider_http_\d+|provider_incomplete|provider_invalid_json|source_invalid_json)$/.test(error.message)?error.message:'analysis_unavailable'
  await admin.from('clickdesk_neutral_reviews').update({status:'technical_failure',lease_token:null,lease_until:null,error_code:code,next_attempt_at:new Date(Date.now()+60*60*1000).toISOString()}).eq('ticket_id',id).eq('status','processing').eq('lease_token',lease)
  return Response.json({processed:0,ticket_id:id,status:'technical_failure',error_code:code},{status:503,headers})
 }
}
