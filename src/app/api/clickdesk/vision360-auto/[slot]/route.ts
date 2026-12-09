import {adminClient,authorizeManager,ApiError,handle} from '@/lib/integration-server'
import {isCxCron} from '@/lib/cx360-diagnostics-server'
import {POST as executeWorker, GET as executeRegular} from '../../vision360-worker/route'
import {POST as executeReconcile} from '../../reconcile/route'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=300
const IDS=['1095970','1096736','1097741','1098478','1098557','1098046'] as const
const REPROCESS_IDS=['1082449','1082894','1082926','1086522','1093401','1094762'] as const
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const production=()=>process.env.VERCEL_ENV==='production'&&process.env.NEXT_PUBLIC_SUPABASE_URL==='https://qmetbydkepfdgfqkdkai.supabase.co'
async function master(request:Request){
 if(!production())throw new ApiError(403,'Disponível apenas em produção.')
 const ctx=await authorizeManager(request)
 if(ctx.role!=='master')throw new ApiError(403,'Acesso exclusivo do perfil Master.')
 return ctx
}
async function executeSlot(id:typeof IDS[number],retryBy?:string){
 if(!production())return json({error:'production_only'},403)
 if(Date.now()>=Date.parse('2026-12-10T00:00:00Z'))return json({status:'expired'})
 const secret=process.env.CRON_SECRET
 if(!secret)return json({error:'configuration_unavailable'},503)
 const admin=adminClient()
 const admitted=retryBy?await admin.rpc('admit_vision360_provider_503_retry',{p_ticket:id,p_requested_by:retryBy}):await admin.rpc('admit_vision360_auto_six_20261202',{p_ticket:id})
 if(admitted.error)return json({error:'admission_unavailable'},503)
 if(admitted.data!==true)return json({ticket_id:id,status:'not_admitted'})
 let status:'done'|'stopped'='stopped',http:number|null=null
 try{
  const result=await executeWorker(new Request('https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({ticket_id:id})}))
  http=result.status
  const outcome=await admin.rpc('vision360_auto_result_20261202',{p_ticket:id})
  if(result.ok&&!outcome.error&&(outcome.data==='convergent_review'||outcome.data==='inconclusive_review'))status='done'
 }catch{/* Stop on any uncertain outcome. No automatic retry. */}
 const settled=retryBy?await admin.from('vision360_auto_six_requests').update({retry_status:status,retry_http_status:http,retry_finished_at:new Date().toISOString()}).eq('ticket_id',id).eq('retry_status','running').select('ticket_id').single():await admin.from('vision360_auto_six_requests').update({status,worker_http_status:http,finished_at:new Date().toISOString()}).eq('ticket_id',id).eq('status','running').select('ticket_id').single()
 if(settled.error||!settled.data)return json({ticket_id:id,status:'unconfirmed'},503)
 const outcome=await admin.rpc('vision360_auto_result_20261202',{p_ticket:id})
 return json({ticket_id:id,status,worker_http_status:http,outcome:outcome.error?'technical_stop':outcome.data},status==='done'?200:503)
}
async function executeReprocess(id:typeof REPROCESS_IDS[number]){
 if(!production())return json({error:'production_only'},403)
 if(Date.now()>=Date.parse('2026-12-04T03:00:00Z'))return json({status:'expired'})
 const secret=process.env.CRON_SECRET
 if(!secret)return json({error:'configuration_unavailable'},503)
 const admin=adminClient()
 const admitted=await admin.rpc('admit_vision360_six_dispatch_20261203',{p_ticket:id})
 if(admitted.error)return json({error:'admission_unavailable'},503)
 if(admitted.data!==true)return json({ticket_id:id,status:'not_admitted'})
 let status:'done'|'stopped'='stopped',http:number|null=null
 try{
  const result=await executeWorker(new Request('https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({ticket_id:id})}))
  http=result.status
  const [queue,analysis]=await Promise.all([
   admin.from('clickdesk_360_work_queue').select('status,attempts,lease_token').eq('ticket_id',id).single(),
   admin.from('clickdesk_qualitative_analyses').select('analysis,validation_status').eq('clickdesk_ticket_id',id).maybeSingle(),
  ])
  const a=analysis.data?.analysis
  if(result.ok&&!queue.error&&!analysis.error&&queue.data?.status==='done'&&queue.data.attempts===2&&queue.data.lease_token===null
   &&analysis.data?.validation_status==='pending'&&a?.exclusion_eligible===false&&a?.primary_cause?.category==='unclear'
   &&a?.dimension_confidence?.rating_cause==='low'&&a?._two_independent_readings===true
   &&Array.isArray(a?.evidence_refs)&&a.evidence_refs.length>0)status='done'
 }catch{/* Any uncertain result stops subsequent slots; never retry automatically. */}
 const settled=await admin.from('vision360_six_dispatch_20261203').update({status,worker_http_status:http,finished_at:new Date().toISOString()}).eq('ticket_id',id).eq('status','running').select('ticket_id').single()
 if(settled.error||!settled.data)return json({ticket_id:id,status:'unconfirmed'},503)
 return json({ticket_id:id,status,worker_http_status:http},status==='done'?200:503)
}

// GET from Vercel cron executes; a Master GET only reads the durable result.
export async function GET(request:Request,{params}:{params:Promise<{slot:string}>}){
 const {slot}=await params
 if(/^(?:[7-9]|1[0-2])$/.test(slot)){
  const id=REPROCESS_IDS[Number(slot)-7]
  if(isCxCron(request)){
   // Cron delivery can be delayed or reordered. Resume the first unfinished
   // authorized ticket; the SQL admission guard remains the atomic authority.
   if(!production())return json({error:'production_only'},403)
   // The six expired pilot slots now serve current-month official rating reconciliation.
   if(Date.now()>=Date.parse('2026-12-04T03:00:00Z'))return executeReconcile(new Request('https://painel-telefone.vercel.app/api/clickdesk/reconcile',{method:'POST',headers:{Authorization:request.headers.get('authorization')||'','Content-Type':'application/json'},body:JSON.stringify({rated_only:true,dry_run:false,limit:12})}))
   const {data,error}=await adminClient().from('vision360_six_dispatch_20261203').select('ticket_id,status')
   if(error||!data)return json({error:'dispatch_state_unavailable'},503)
   if(data.some(row=>row.status!=='done'))return json({status:'blocked'})
   const next=REPROCESS_IDS.find(ticket=>!data.some(row=>row.ticket_id===ticket))
   if(!next)return json({status:'complete'})
   return executeReprocess(next)
  }
  return handle(async()=>{
   const {admin}=await master(request)
   const [q,d]=await Promise.all([
    admin.from('clickdesk_360_work_queue').select('ticket_id,status,attempts,error_code,completed_at').eq('ticket_id',id).single(),
    admin.from('vision360_six_dispatch_20261203').select('ticket_id,status,worker_http_status,requested_at,finished_at').eq('ticket_id',id).maybeSingle(),
   ])
   if(q.error||d.error||!q.data)throw new ApiError(503,'Estado indisponível.')
   return json({tickets:[{...q.data,dispatch:d.data??null}]})
  })
 }
 if(!/^[1-6]$/.test(slot))return json({error:'scope_invalid'},400)
 const id=IDS[Number(slot)-1]
 if(isCxCron(request)){
  if(!production())return json({error:'production_only'},403)
  const admin=adminClient()
  const completed=await Promise.all(IDS.map(ticket=>admin.rpc('vision360_auto_completed_20261202',{p_ticket:ticket})))
  if(completed.some(row=>row.error))return json({error:'dispatch_state_unavailable'},503)
  if(completed.every(row=>row.data===true))return executeRegular(request)
  return executeSlot(id)
 }
 return handle(async()=>{
  const {admin}=await master(request)
  const [q,a,o]=await Promise.all([
   admin.from('clickdesk_360_work_queue').select('ticket_id,status,attempts,error_code,completed_at').eq('ticket_id',id).single(),
   admin.from('vision360_auto_six_requests').select('ticket_id,status,worker_http_status,retry_status,retry_http_status').eq('ticket_id',id).maybeSingle(),
   admin.rpc('vision360_auto_result_20261202',{p_ticket:id})
  ])
  if(q.error||a.error||o.error||!q.data)throw new ApiError(503,'Estado indisponível.')
  return json({tickets:[{...q.data,error_code:typeof q.data.error_code==='string'&&/^[a-z0-9_:]{1,120}$/.test(q.data.error_code)?q.data.error_code:null,manual:a.data??null,outcome:o.data}]})
 })
}
// Explicit Master continuation; no other tickets or retries can be admitted.
export async function POST(request:Request,{params}:{params:Promise<{slot:string}>}){
 return handle(async()=>{
  const {userId}=await master(request)
  const {slot}=await params
  if(!/^[3-6]$/.test(slot))throw new ApiError(400,'Fora da retomada.')
  const id=IDS[Number(slot)-1]
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ApiError(415,'Use JSON.')
  const raw=await request.text()
  if(raw.length>256)throw new ApiError(400,'Solicitação inválida.')
  let body:unknown
  try{body=JSON.parse(raw)}catch{throw new ApiError(400,'Solicitação inválida.')}
  if(!body||typeof body!=='object'||Array.isArray(body)||(body as {ticket_id?:unknown}).ticket_id!==id)throw new ApiError(400,'Informe o ticket exato da etapa.')
  const retry=Object.keys(body).length===2&&id==='1097741'&&(body as {action?:unknown}).action==='retry_provider_503'
  if(Object.keys(body).length!==1&&!retry)throw new ApiError(400,'Ação não autorizada para esta etapa.')
  return executeSlot(id,retry?userId:undefined)
 })
}
