import {adminClient} from '@/lib/integration-server'
import {isCxCron} from '@/lib/cx360-diagnostics-server'
import {runActivation,readEvidence,type Work,type Store,type ExactContext,record} from '@/lib/vision360-activation/runner'

import {encodeVerifiedSnapshot,decodeVerifiedSnapshot,transientProfessionalFailure,professionalRetryDelay} from '@/lib/vision360-activation/verified-snapshot'
import {runProfessionalPilot} from '@/lib/vision360-activation/professional-feedback'

export const runtime='nodejs'
export const maxDuration=300
export const dynamic='force-dynamic'
const SCOPE={
 "1082449": {"name":"João Pedro Vianey","ratedAt":"2026-11-03T12:48:00.000Z","hash":"547c4124df4c459a2a72abf177a52dff499d823cb9ace71ea3a3b680220eeb35","lastMessage":"3822304","label":"negative"},
 "1082894": {"name":"Miguel Augusto","ratedAt":"2026-11-03T15:13:00.000Z","hash":"2d831a5cda2365dae321dcbab4c1c8b7ca820e4cdc332964d4e78c2f1d7785b5","lastMessage":"3833377","label":"negative"},
 "1082926": {"name":"Thiago Reis","ratedAt":"2026-11-03T19:56:00.000Z","hash":"bdcd0a5cd971ae4f9f10710b529b3b550c3bc81e8fd8bf75185f8ec566e03d78","lastMessage":"3850940","label":"negative"},
 "1083324": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-04T13:17:00.000Z",
  "hash": "46e05da9bf9a8f642b1d7c82c9abc1df1b77b57661bd1fa501c31000edc9a419",
  "lastMessage": "3847454",
  "label": "negative"
 },
 "1085038": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-04T19:38:00.000Z",
  "hash": "94336f2ee8cf7bf02f894fcd1ed7d5191193a48508bfc220b2da5ade7f20c0f6",
  "lastMessage": "3867307",
  "label": "negative"
 },
 "1085727": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-05T18:30:00.000Z",
  "hash": "d0d4cc9e2f36440df99520df397028e8b7c4fd6b6112d32fc4391cc6596e9d4a",
  "lastMessage": "3874641",
  "label": "negative"
 },
 "1086522": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-05T14:34:00.000Z",
  "hash": "4f8e9bdc62acab52b241c99f129b06e81adc82db5b6e80c05421b4b4ceaee5f9",
  "lastMessage": "3886596",
  "label": "negative"
 },
 "1088556": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-06T14:30:00.000Z",
  "hash": "5725f758902379c074ddf85014270870af9b4a5d1a87d3631e4a1d3a9ba870f3",
  "lastMessage": "3919781",
  "label": "negative"
 },
 "1092484": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-11T13:17:00.000Z",
  "hash": "b6fa77fd7665b1c573a06d7308ef1457d8417a1eb64fb70f3f7f09cb30bd5720",
  "lastMessage": "3979274",
  "label": "negative"
 },
 "1092857": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-12T13:21:00.000Z",
  "hash": "c8cf622a063ed6feedc55a3642cbaec8a86b0e3c14e3adc862b94a302cb76033",
  "lastMessage": "3999221",
  "label": "negative"
 },
 "1093401": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-16T12:36:00.000Z",
  "hash": "d5d400262b1d93e2268058c2255137018bc53fe93e6fb51ad9dee9868609cb6f",
  "lastMessage": "4026434",
  "label": "negative"
 },
 "1094762": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-13T14:42:00.000Z",
  "hash": "652a27e689bd1eec03baa2eab0ae963a77026c45c24be44c605d0ce6a72d705f",
  "lastMessage": "4020684",
  "label": "negative"
 },
 "1095970": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-16T19:00:00.000Z",
  "hash": "a60db62b032218599df05501b0837baef60adef3ec9a1465331bf77568875f38",
  "lastMessage": "4048349",
  "label": "positive"
 },
 "1096509": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-16T15:59:00.000Z",
  "hash": "d4a4bb242e4fd48480a6b9cb30b84eaba200a96b626cdf4ae9528a27865977a4",
  "lastMessage": "4042948",
  "label": "positive"
 },
 "1096736": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-16T19:20:00.000Z",
  "hash": "a549ddb3855b611a93ae82d1c2c00fd0c08de0582b01dc03123acd764536b625",
  "lastMessage": "4049160",
  "label": "positive"
 },
 "1097337": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-17T13:48:00.000Z",
  "hash": "65f5e7eb0b085364f97a1af7394cde84a22a2578a863c81698baaba9f5e504ad",
  "lastMessage": "4056943",
  "label": "positive"
 },
 "1097741": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-17T16:33:00.000Z",
  "hash": "ce69a8075d77b58b3f0fe67b8375d4bc9dff27b7b3084b62179d01340cf8e0a8",
  "lastMessage": "4061517",
  "label": "positive"
 },
 "1097756": {
  "name": "Karolyne Moreira",
  "ratedAt": "2026-11-17T20:09:00.000Z",
  "hash": "03703be06bc09a8504554d115b726dc2233917e7d1b977cb476c83f9229e31f7",
  "lastMessage": "4063193",
  "label": "positive"
 },
 "1098046": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-18T21:01:00.000Z",
  "hash": "64328f1881d3e0cc8c3b218f0ef62ff662e7dd5b989139909346f0f4a2c77969",
  "lastMessage": "4087268",
  "label": "positive"
 },
 "1098236": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-18T20:24:00.000Z",
  "hash": "bd3ecd72bbfb29e0421f3aea7353b87cef8de048d9a1f2677187386a184320bf",
  "lastMessage": "4086386",
  "label": "positive"
 },
 "1098478": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-18T12:25:00.000Z",
  "hash": "79602fdb8e47efa27a8d26b32fc305e2df5fea12e8fe9c1310abdc4c1870f924",
  "lastMessage": "4071861",
  "label": "positive"
 },
 "1098548": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-18T13:35:00.000Z",
  "hash": "40e162f98ac682c9d4a774b5f2f7ab2991a4bfe99dafd05ae61040ea9c7d631c",
  "lastMessage": "4074233",
  "label": "positive"
 },
 "1098557": {
  "name": "Thiago Reis",
  "ratedAt": "2026-11-18T13:15:00.000Z",
  "hash": "5334df14eef8f55b2e1fe8af34e1da753ecc7118e8b7d5293d355981e1b2e67e",
  "lastMessage": "4073525",
  "label": "positive"
 }
} as const
const EXACT_PILOT:Record<string,{cutoff:string;closedAt:string}>={
 '1088556':{cutoff:'2026-11-06T14:30:57.000Z',closedAt:'2026-11-06T14:30:39.000Z'},
 '1096509':{cutoff:'2026-11-16T15:59:59.000Z',closedAt:'2026-11-16T15:59:56.000Z'},
 '1095970':{cutoff:'2026-11-16T19:00:30.000Z',closedAt:'2026-11-16T19:00:24.000Z'},
 '1096736':{cutoff:'2026-11-16T19:20:59.000Z',closedAt:'2026-11-16T19:20:31.000Z'},
 '1097741':{cutoff:'2026-11-17T16:33:43.000Z',closedAt:'2026-11-17T16:33:28.000Z'},
 '1098478':{cutoff:'2026-11-18T12:25:08.000Z',closedAt:'2026-11-18T12:25:03.000Z'},
 '1098557':{cutoff:'2026-11-18T13:15:53.000Z',closedAt:'2026-11-18T13:15:49.000Z'},
 '1098046':{cutoff:'2026-11-18T21:01:56.000Z',closedAt:'2026-11-18T21:01:30.000Z'}
}
type Allowed=keyof typeof SCOPE
type Spec={name:string;ratedAt:string;hash:string;lastMessage:string;label:'positive'|'negative'}
type AutomaticCandidate={analyst_id:string;team_id:string;occurred_date:string;original_label:string;last_public_at:string;evidence_version:string}
const REPROCESS_SIX=new Set(['1082449','1082894','1082926','1086522','1093401','1094762'])
const brDate=(value:unknown)=>{const date=new Date(String(value));if(!Number.isFinite(date.getTime()))return null;const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);const part=(key:string)=>parts.find(p=>p.type===key)?.value;return part('year')+'-'+part('month')+'-'+part('day')}
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
export async function POST(request:Request){
 if(!isCxCron(request))return json({error:'unauthorized'},401)
 if(process.env.VERCEL_ENV!=='production'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://qmetbydkepfdgfqkdkai.supabase.co')return json({error:'production_only'},403)
 let input:Record<string,unknown>
 try{input=record(await request.json())}catch{return json({error:'invalid_request'},400)}
 if(Object.keys(input).length!==1||typeof input.ticket_id!=='string'||!Object.hasOwn(SCOPE,input.ticket_id))return json({error:'scope_invalid'},400)
 const id=input.ticket_id as Allowed
 return execute(id,SCOPE[id])
}
// The existing authenticated cron invokes one database-selected candidate. No ticket ID from the request.
// Reuse the six existing daily cron slots. Each ticket keeps its own atomic claim.
// Never raise the database's daily cap or start another ticket after a technical failure.
const DISPATCH_MAX=6
const DISPATCH_DEADLINE_MS=275000
// Observed completed attempts took up to 112s. Preserve 155s for a new
// attempt including source verification; the overall deadline remains binding.
const DISPATCH_MIN_REMAINING_MS=155000
async function professionalPilot(request:Request){
 if(process.env.VERCEL_ENV!=='production'||process.env.VERCEL_GIT_COMMIT_REF!=='main'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://qmetbydkepfdgfqkdkai.supabase.co')return json({error:'production_only'},403)
 const token=request.headers.get('X-Vision360-Professional-Pilot')
 if(!token||!/^[a-f0-9]{64}$/.test(token))return json({error:'unauthorized'},401)
 const admin=adminClient()
 const claim=await admin.rpc('claim_vision360_professional_pilot',{p_token:token})
 if(claim.error)return json({error:'pilot_admission_unavailable'},503)
 const ctx=record(claim.data)
 if(ctx.id!=='1090725'||typeof ctx.lease!=='string')return json({error:'unauthorized'},401)
 try{
  const feedback=await runProfessionalPilot(ctx,process.env)
  const result=await admin.rpc('finish_vision360_professional_pilot',{p_lease:ctx.lease,p_feedback:feedback,p_error:null})
  if(result.error||result.data!==true)throw Error('professional_result_not_saved')
  return json({status:'done',ticket_id:ctx.id,csat_changed:false})
 }catch(error){
  const code=error instanceof Error&&/^professional_[a-z0-9_]{1,60}$/.test(error.message)?error.message:'professional_pilot_failed'
  const result=await admin.rpc('finish_vision360_professional_pilot',{p_lease:ctx.lease,p_feedback:null,p_error:code})
  return json({status:'failed',error:result.error||result.data!==true?'professional_result_not_saved':code},503)
 }
}
export async function GET(request:Request){
 if(new URL(request.url).searchParams.get('professional_pilot')==='1')return professionalPilot(request)
 const nativeCron=isCxCron(request)
 const token=nativeCron?null:request.headers.get('X-Vision360-Dispatch')
 if(!nativeCron&&(!token||!/^[a-f0-9]{64}$/.test(token)))return json({error:'unauthorized'},401)
 if(process.env.VERCEL_ENV!=='production'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://qmetbydkepfdgfqkdkai.supabase.co')return json({error:'production_only'},403)
 if(!nativeCron){
  if(process.env.VERCEL_GIT_COMMIT_REF!=='main')return json({error:'production_only'},403)
  try{
   const admission=await adminClient().rpc('consume_vision360_dispatch_token',{p_token:token})
   if(admission.error)return json({error:'dispatch_authorization_unavailable'},503)
   if(admission.data!==true)return json({error:'unauthorized'},401)
  }catch{return json({error:'dispatch_authorization_unavailable'},503)}
 }
 const start=Date.now(),deadline=start+DISPATCH_DEADLINE_MS
 const results:Record<string,unknown>[]=[]
 for(let n=0;n<DISPATCH_MAX&&(n===0||deadline-Date.now()>=DISPATCH_MIN_REMAINING_MS);n++){
  const response=await nextAutomatic(deadline)
  if(!response.ok)return json({status:'stopped',results,error:'dispatch_not_confirmed'},response.status)
  const body=record(await response.json())
  if(body.status==='idle')break
  if(!Array.isArray(body.results)||body.results.length!==1)return json({status:'stopped',results,error:'dispatch_not_confirmed'},503)
  const result=record(body.results[0])
  results.push(result)
  if(result.status==='done')continue
  if(result.status==='not_pending'&&typeof result.ticket_id==='string'){
   // Only skip a candidate whose preflight explicitly deferred it. No model retry.
   const {data,error}=await adminClient().from('clickdesk_360_work_queue').select('status,attempts,error_code,next_attempt_at').eq('ticket_id',result.ticket_id).single()
   if(!error&&data?.status==='pending'&&data.attempts===0&&data.error_code==='automatic_preflight_gap'&&Date.parse(data.next_attempt_at)>Date.now())continue
  }
  // Accelerated scheduling must stop on a technical failure or uncertain claim.
  if(!nativeCron)return json({status:'stopped',results,error:'dispatch_not_confirmed'},503)
  break
 }
 console.info('vision360_dispatch_summary',{examined:results.length,done:results.filter(r=>r.status==='done').length,elapsed_ms:Date.now()-start,remaining_ms:Math.max(0,deadline-Date.now()),last_status:results.at(-1)?.status??'idle'})
 return json(results.length?{results,csat_changed:false}:{status:'idle'})
}
async function nextAutomatic(deadline:number){
 try{
  const admin=adminClient()
  const result=await admin.rpc('next_vision360_automatic_candidate',{p_ticket:null})
  if(result.error||!Array.isArray(result.data))return json({error:'candidate_unavailable'},503)
  if(result.data.length===0)return json({status:'idle'})
  if(result.data.length!==1)return json({error:'candidate_invalid'},503)
  const c=record(result.data[0])
  const valid=c.satisfaction_label==='positive'||c.satisfaction_label==='negative'
  if(!valid||typeof c.ticket_id!=='string'||!/^\d{1,20}$/.test(c.ticket_id)||typeof c.source_hash!=='string'||!(/^[a-f0-9]{64}$/).test(c.source_hash)
   ||typeof c.analyst_name!=='string'||!c.analyst_name||typeof c.rated_at!=='string'||!Number.isFinite(Date.parse(c.rated_at))
   ||typeof c.last_public_message_id!=='string'||typeof c.last_public_at!=='string'||!Number.isFinite(Date.parse(c.last_public_at))
   ||typeof c.evidence_version!=='string'||!c.evidence_version||typeof c.analyst_id!=='string'||typeof c.team_id!=='string'||typeof c.occurred_date!=='string'||typeof c.original_label!=='string'
   ||!(['Bom','Ótimo','Ruim','Péssimo'].includes(c.original_label)))return json({error:'candidate_invalid'},503)
  const spec:Spec={name:c.analyst_name,ratedAt:c.rated_at,hash:c.source_hash,lastMessage:c.last_public_message_id,label:c.satisfaction_label as Spec['label']}
  return execute(c.ticket_id,spec,{analyst_id:c.analyst_id,team_id:c.team_id,occurred_date:c.occurred_date,original_label:c.original_label,last_public_at:c.last_public_at,evidence_version:c.evidence_version},deadline)
 }catch{return json({error:'candidate_unavailable'},503)}
}
async function execute(id:string,spec:Spec,automatic?:AutomaticCandidate,deadline?:number){
 const admin=adminClient()
 // Bound network I/O by the invocation budget, without changing the model or prompt.
 const boundedFetch:typeof fetch=(input,init)=>{
  if(deadline===undefined)return fetch(input,init)
  const remaining=deadline-Date.now()
  if(remaining<=0)return Promise.reject(new DOMException('Dispatch deadline','TimeoutError'))
  const limit=AbortSignal.timeout(remaining)
  return fetch(input,{...init,signal:init?.signal?AbortSignal.any([init.signal,limit]):limit})
 }
 // A candidate with an unverified conversation remains pending, with a bounded postponement.
 async function defer(code:'automatic_preflight_gap'|'automatic_source_unavailable',retry?:{attempts:number;error_code:string}){
  if(!automatic)return
  const result=await admin.from('clickdesk_360_work_queue').update({next_attempt_at:new Date(Date.now()+24*60*60*1000).toISOString(),error_code:retry?.error_code??code,updated_at:new Date().toISOString()}).eq('ticket_id',id).eq('status',retry?'failed':'pending').eq('attempts',retry?.attempts??0).is('lease_token',null).is('lease_until',null)
  if(result.error)throw Error('preflight_state_unavailable')
 }
 let verifiedExact:ExactContext|undefined, verifiedLedgerVersion:string|undefined
 let preflightSnapshot:ReturnType<typeof encodeVerifiedSnapshot>|undefined
 const loadSnapshotRow=async()=>{
  const result=await admin.from('clickdesk_360_verified_conversations').select('*').eq('ticket_id',id).eq('source_hash',spec.hash).eq('ledger_version',automatic?.evidence_version??'').gt('expires_at',new Date().toISOString()).maybeSingle()
  if(result.error)throw Error('professional_snapshot_unavailable')
  return result.data
 }
 const context=async(work:Work)=>{
  const [ledger,rating,person,pending,existing]=await Promise.all([
   admin.from('clickdesk_final_ticket_ledger').select('*').eq('ticket_id',id).single(),
   admin.from('clickdesk_event_ratings').select('*').eq('ticket_id',id).single(),
   admin.from('chat_analysts').select('name,active,team_id').eq('id',work.analyst_id).single(),
   admin.from('clickdesk_final_ticket_pending').select('ticket_id').eq('ticket_id',id).maybeSingle(),
   admin.from('clickdesk_qualitative_analyses').select('id').eq('clickdesk_ticket_id',id).maybeSingle(),
  ])
  const l=record(ledger.data),r=record(rating.data),p=record(person.data)
  const matches=!ledger.error&&!rating.error&&!person.error&&!pending.error&&!pending.data&&!existing.error&&!existing.data&&p.active===true&&p.name===spec.name&&p.team_id===work.team_id&&l.analyst_id===work.analyst_id&&l.team_id===work.team_id&&l.occurred_date===work.occurred_date&&l.satisfaction_label===spec.label&&work.satisfaction_label===spec.label&&l.last_public_message_id===spec.lastMessage&&l.rating_timestamp_warning===false&&r.analyst_id===work.analyst_id&&r.source_hash===spec.hash&&Date.parse(String(r.rated_at))===Date.parse(spec.ratedAt)
  const exactMatches=!verifiedExact||(String(l.last_public_message_id)===verifiedExact.lastMessageId&&Date.parse(String(l.last_public_at))===Date.parse(verifiedExact.lastMessageAt)&&l.evidence_version===verifiedLedgerVersion&&r.source_hash===verifiedExact.ratingHash&&r.original_label===verifiedExact.originalLabel&&r.sentiment===verifiedExact.sentiment)
  const automaticMatches=!automatic||(work.analyst_id===automatic.analyst_id&&work.team_id===automatic.team_id&&work.occurred_date===automatic.occurred_date&&r.team_id===automatic.team_id&&(r.occurred_date===automatic.occurred_date||(typeof r.occurred_date==='string'&&r.occurred_date>automatic.occurred_date&&r.occurred_date===brDate(r.rated_at)&&l.occurred_date===brDate(l.last_public_at)))&&r.original_label===automatic.original_label&&r.sentiment===spec.label&&l.evidence_version===automatic.evidence_version&&Date.parse(String(l.last_public_at))===Date.parse(automatic.last_public_at))
  return {analystName:spec.name,ratedAt:spec.ratedAt,area:typeof l.area==='string'?l.area:null,ratingLabel:r.original_label==='Neutro'?'neutral' as const:spec.label,ledgerMatches:matches&&exactMatches&&automaticMatches,...(verifiedExact?{exact:verifiedExact}:{})}
 }
 const store:Store={
  async claim(ticketId){
   if(ticketId!==id)return null
   const candidate=await admin.from('clickdesk_360_work_queue').select('*').eq('ticket_id',id).single()
   if(candidate.error||!candidate.data)return null
   if(!(await context(candidate.data as Work)).ledgerMatches){await defer('automatic_preflight_gap');return null}
   const target=EXACT_PILOT[id]
   if(target||automatic){
    const w=record(candidate.data)
    const retry503=!automatic&&id==='1097741'&&w.status==='failed'&&w.attempts===1&&w.error_code==='provider_http_503'&&w.lease_token===null
    const retry=automatic&&w.status==='failed'&&(w.attempts===1||w.attempts===2)&&typeof w.error_code==='string'&&transientProfessionalFailure(w.error_code)&&w.lease_token===null?{attempts:w.attempts,error_code:w.error_code}:undefined
    if(retry503){
     const retry=await admin.from('vision360_auto_six_requests').select('retry_status').eq('ticket_id',id).eq('status','stopped').maybeSingle()
     if(retry.error||retry.data?.retry_status!=='running')return null
    }else if(!retry&&(w.status!=='pending'||w.attempts!==0||w.lease_token!==null))return null
    const [ledger,rating]=await Promise.all([admin.from('clickdesk_final_ticket_ledger').select('last_public_message_id,last_public_at,evidence_version').eq('ticket_id',id).single(),admin.from('clickdesk_event_ratings').select('source_hash,original_label,sentiment').eq('ticket_id',id).single()])
    const l=record(ledger.data),r=record(rating.data)
    if(ledger.error||rating.error||r.source_hash!==spec.hash||typeof l.evidence_version!=='string'||typeof l.last_public_at!=='string'||typeof r.original_label!=='string'||typeof r.sentiment!=='string'){await defer('automatic_preflight_gap');return null}
    // A cache hit is tied to the same official vote and ledger revision, never to ticket ID alone.
    const cached=automatic?await loadSnapshotRow():null
    if(cached){
     const snapshot=record(cached)
     verifiedExact={cutoff:String(snapshot.exact_rated_at),closedAt:String(snapshot.closed_at),sourceVersion:String(snapshot.source_version),lastMessageId:String(l.last_public_message_id),lastMessageAt:new Date(String(l.last_public_at)).toISOString(),ratingHash:spec.hash,originalLabel:r.original_label,sentiment:r.sentiment,allowAdjacentClosureEvent:true}
     verifiedLedgerVersion=l.evidence_version
     decodeVerifiedSnapshot(cached,await context(candidate.data as Work),verifiedLedgerVersion)
    }else{
    const api=process.env.CLICKDESK_API_KEY,account=process.env.CLICKDESK_ACCOUNT_ID
    if(!api||!account){await defer('automatic_source_unavailable',retry);return null}
    const get=async(path:string)=>{
     const response=await boundedFetch('https://api.desk.click.app/api/v1'+path,{cache:'no-store',headers:{Authorization:'Bearer '+api,'X-Account-Id':account,Accept:'application/json'},signal:AbortSignal.timeout(20000)})
     if(!response.ok)throw Error('source_unavailable')
     return response.json()
    }
    let raw:Record<string,unknown>
    try{raw=record(await get('/tickets/'+id))}catch(error){if(!automatic)throw error;await defer('automatic_source_unavailable',retry);return null}
    const detail=record(raw.ticket??raw.data??raw)
    if(typeof detail.updated_at!=='string'){await defer('automatic_preflight_gap',retry);return null}
    const sourceRating=record(detail.satisfaction)
    const iso=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null
    const cutoff=automatic?iso(sourceRating.rated_at):target?.cutoff,closedAt=automatic?iso(detail.closed_at):target?.closedAt
    if(!cutoff||!closedAt){await defer('automatic_preflight_gap',retry);return null}
    verifiedExact={cutoff,closedAt,sourceVersion:detail.updated_at,lastMessageId:String(l.last_public_message_id),lastMessageAt:new Date(String(l.last_public_at)).toISOString(),ratingHash:spec.hash,originalLabel:r.original_label,sentiment:r.sentiment,...(automatic?{allowAdjacentClosureEvent:true}:{})}
    verifiedLedgerVersion=l.evidence_version
    let preflight:Awaited<ReturnType<typeof readEvidence>>
    try{preflight=await readEvidence(id,await context(candidate.data as Work),get,true)}catch(error){if(!automatic)throw error;await defer('automatic_source_unavailable',retry);return null}
    if(preflight.gaps.length||!preflight.prepared.ready||preflight.prepared.cutoff!==cutoff){if(automatic)console.warn('vision360_automatic_preflight',{ticket_id:id,gaps:preflight.gaps.filter(g=>/^[a-z0-9_]{1,80}$/.test(g)).slice(0,12)});await defer('automatic_preflight_gap',retry);return null}
     if(automatic)preflightSnapshot=encodeVerifiedSnapshot(preflight,await context(candidate.data as Work))
    }
   }
   if((target||automatic)&&(!verifiedExact||!verifiedLedgerVersion))return null
   const claimed=(target||automatic)&&verifiedExact&&verifiedLedgerVersion
    ?await admin.rpc(automatic?'claim_vision360_automatic_work':id==='1088556'||id==='1096509'?'claim_vision360_exact_pilot_20261202':'claim_vision360_exact_batch_20261202',{p_ticket:id,p_rating_hash:spec.hash,p_exact_rated_at:verifiedExact.cutoff,p_closed_at:verifiedExact.closedAt,p_last_message_id:verifiedExact.lastMessageId,p_last_public_at:verifiedExact.lastMessageAt,p_ledger_version:verifiedLedgerVersion,...(automatic?{p_source_version:verifiedExact.sourceVersion}:{})})
    :await admin.rpc(REPROCESS_SIX.has(id)?'claim_vision360_reprocess_six_20261203':'claim_vision360_batch20_work',{p_ticket:id,p_rating_hash:spec.hash})
   if(claimed.error)throw Error('claim_unavailable')
   if(!Array.isArray(claimed.data)||claimed.data.length!==1)return null
   return claimed.data[0] as Work
  },context,
  ...(automatic?{async loadVerifiedEvidence(work:Work,ctx:Awaited<ReturnType<typeof context>>){
   if(!ctx.ledgerMatches||!verifiedLedgerVersion)throw Error('professional_snapshot_invalid')
   if(preflightSnapshot){
    const saved=await admin.rpc('save_vision360_verified_conversation',{p_ticket:id,p_lease:work.lease_token,p_transcript:preflightSnapshot.transcript_text,p_hash:preflightSnapshot.transcript_hash,p_coverage:preflightSnapshot.coverage})
    if(saved.error||saved.data!==true)throw Error('professional_snapshot_not_saved')
    preflightSnapshot=undefined
   }
   return decodeVerifiedSnapshot(await loadSnapshotRow(),ctx,verifiedLedgerVersion)
  }}:{}),
  async finish(work,analysis,model,hash,characters){
   if(!(await context(work)).ledgerMatches)return false
   const lease=await admin.from('clickdesk_360_work_queue').select('ticket_id').eq('ticket_id',id).eq('status','processing').eq('lease_token',work.lease_token).gt('lease_until',new Date().toISOString()).maybeSingle()
   if(lease.error||!lease.data)return false
   const result=await admin.rpc(!automatic&&REPROCESS_SIX.has(id)?'finish_vision360_reprocess_six_20261203':'finish_clickdesk_360_activation',{p_ticket:id,p_lease:work.lease_token,p_analysis:analysis,p_model:model,p_hash:hash,p_characters:characters,p_rating_hash:spec.hash})
   return !result.error&&result.data===true
  },
  async fail(work,code){
   const result=await admin.from('clickdesk_360_work_queue').update({status:'failed',error_code:code,lease_token:null,lease_until:null,updated_at:new Date().toISOString(),...(automatic&&transientProfessionalFailure(code)&&work.attempts<3?{next_attempt_at:new Date(Date.now()+professionalRetryDelay(code,work.attempts)).toISOString()}: {})}).eq('ticket_id',id).eq('status','processing').eq('lease_token',work.lease_token)
   if(result.error)throw Error('result_not_saved')
  },
 }
 try{return json(await runActivation({ids:[id],allowlist:automatic?[id]:Object.keys(SCOPE),store,textOnly:true,...(automatic?{fetchImpl:boundedFetch,professionalOnly:true}:{}),env:{...process.env,GEMINI_MODEL:process.env.CX360_MODEL?.trim()||'gemini-3.5-flash-lite'}}))}catch{return json({error:'activation_unavailable'},503)}
}
