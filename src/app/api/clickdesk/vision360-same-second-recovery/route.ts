import {adminClient,authorizeManager,ApiError,handle,json} from '@/lib/integration-server'
import {isCxCron} from '@/lib/cx360-diagnostics-server'
import {POST as executeWorker} from '../vision360-worker/route'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=300
const ID='1096736'
const TABLE='vision360_same_second_recovery_20261202'
const production=()=>process.env.VERCEL_ENV==='production'&&process.env.NEXT_PUBLIC_SUPABASE_URL==='https://qmetbydkepfdgfqkdkai.supabase.co'
async function master(request:Request){
 if(!production())throw new ApiError(403,'Disponível apenas em produção.')
 const ctx=await authorizeManager(request)
 if(ctx.role!=='master')throw new ApiError(403,'Acesso exclusivo do perfil Master.')
 return ctx
}
async function recover(admin:ReturnType<typeof adminClient>,userId:string|null){
 if(Date.now()>=Date.parse('2026-12-03T00:00:00Z'))return json({ticket_id:ID,status:'expired'})
 const secret=process.env.CRON_SECRET
 if(!secret)throw new ApiError(503,'Executor indisponível.')
 const admitted=await admin.rpc('admit_vision360_same_second_recovery_20261202',{p_requested_by:userId})
 if(admitted.error)throw new ApiError(503,'Admissão indisponível.')
 if(admitted.data!==true)return json({ticket_id:ID,status:'not_admitted'})
 let status:'done'|'stopped'='stopped',http:number|null=null
 try{
  const response=await executeWorker(new Request('https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({ticket_id:ID})}))
  http=response.status
  const [q,a]=await Promise.all([
   admin.from('clickdesk_360_work_queue').select('status,attempts,lease_token').eq('ticket_id',ID).single(),
   admin.from('clickdesk_qualitative_analyses').select('id,validation_status,analysis').eq('clickdesk_ticket_id',ID).single()
  ])
  if(response.ok&&!q.error&&!a.error&&q.data?.status==='done'&&q.data.attempts===1&&q.data.lease_token===null&&a.data?.validation_status==='pending'&&a.data.analysis?.exclusion_eligible===false&&a.data.analysis?._source_coverage?.exact_rating_at==='2026-11-16T19:20:59.000Z'&&a.data.analysis?._two_independent_readings===true&&a.data.analysis?._readings_agreed===true)status='done'
 }catch{/* No automatic repeat. */}
 const settled=await admin.from(TABLE).update({status,worker_http_status:http,finished_at:new Date().toISOString()}).eq('ticket_id',ID).eq('status','running').select('ticket_id').single()
 if(settled.error||!settled.data)return json({ticket_id:ID,status:'unconfirmed'},503)
 return json({ticket_id:ID,status,worker_http_status:http},status==='done'?200:503)
}
export async function GET(request:Request){return handle(async()=>{
 if(isCxCron(request)){
  if(!production())throw new ApiError(403,'Disponível apenas em produção.')
  return recover(adminClient(),null)
 }
 const {admin}=await master(request)
 const [q,a]=await Promise.all([admin.from('clickdesk_360_work_queue').select('ticket_id,status,attempts,error_code,completed_at').eq('ticket_id',ID).single(),admin.from(TABLE).select('ticket_id,status,worker_http_status').eq('ticket_id',ID).maybeSingle()])
 if(q.error||a.error||!q.data)throw new ApiError(503,'Estado indisponível.')
 return json({tickets:[{...q.data,error_code:typeof q.data.error_code==='string'&&/^[a-z0-9_:]{1,120}$/.test(q.data.error_code)?q.data.error_code:null,manual:a.data??null}]})
})}
export async function POST(request:Request){return handle(async()=>{
 const {admin,userId}=await master(request)
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ApiError(415,'Use JSON.')
 const raw=await request.text()
 if(raw.length>256)throw new ApiError(400,'Solicitação inválida.')
 let b:unknown
 try{b=JSON.parse(raw)}catch{throw new ApiError(400,'Solicitação inválida.')}
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||(b as {ticket_id?:unknown}).ticket_id!==ID)throw new ApiError(400,'Ticket fora da retomada.')
 return recover(admin,userId)
})}
