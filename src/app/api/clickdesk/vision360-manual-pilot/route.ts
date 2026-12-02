import {authorizeManager,ApiError,handle,json} from '@/lib/integration-server'
import {POST as executeWorker} from '../vision360-worker/route'

export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=300
const IDS=['1088556','1096509'] as const
const production=()=>process.env.VERCEL_ENV==='production'&&process.env.NEXT_PUBLIC_SUPABASE_URL==='https://qmetbydkepfdgfqkdkai.supabase.co'
async function master(request:Request){
 if(!production())throw new ApiError(403,'Disponível apenas em produção.')
 const context=await authorizeManager(request)
 if(context.role!=='master')throw new ApiError(403,'Acesso exclusivo do perfil Master.')
 return context
}
const safeError=(code:unknown)=>typeof code==='string'&&/^[a-z0-9_:]{1,120}$/.test(code)?code:null
export async function GET(request:Request){return handle(async()=>{
 const {admin}=await master(request)
 const [queue,audit]=await Promise.all([
  admin.from('clickdesk_360_work_queue').select('ticket_id,status,attempts,error_code,completed_at').in('ticket_id',IDS),
  admin.from('vision360_manual_pilot_requests').select('ticket_id,status,requested_at,finished_at,worker_http_status').in('ticket_id',IDS)
 ])
 if(queue.error||audit.error||queue.data?.length!==2)throw new ApiError(503,'Estado do piloto indisponível.')
 return json({tickets:queue.data.map(q=>({...q,error_code:safeError(q.error_code),manual:audit.data?.find(a=>a.ticket_id===q.ticket_id)??null}))})
})}
export async function POST(request:Request){return handle(async()=>{
 const {admin,userId}=await master(request)
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new ApiError(415,'Use JSON.')
 const raw=await request.text()
 if(raw.length>256)throw new ApiError(400,'Solicitação inválida.')
 let body:unknown
 try{body=JSON.parse(raw)}catch{throw new ApiError(400,'Solicitação inválida.')}
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==1||!Object.hasOwn(body,'ticket_id'))throw new ApiError(400,'Informe um único ticket.')
 const id=(body as {ticket_id:unknown}).ticket_id
 if(id!=='1088556'&&id!=='1096509')throw new ApiError(400,'Ticket fora do piloto.')
 const secret=process.env.CRON_SECRET
 if(!secret)throw new ApiError(503,'Executor indisponível.')
 const queue=await admin.from('clickdesk_360_work_queue').select('status,attempts,lease_token').eq('ticket_id',id).single()
 if(queue.error||!queue.data)throw new ApiError(503,'Fila indisponível.')
 if(queue.data.status!=='pending'||queue.data.attempts!==0||queue.data.lease_token!==null)throw new ApiError(409,'Ticket não está elegível para o piloto.')
 // Durable admission: exactly one administrative invocation per ticket; only one running.
 const admission=await admin.from('vision360_manual_pilot_requests').insert({ticket_id:id,requested_by:userId}).select('id').single()
 if(admission.error||!admission.data){
  if(admission.error?.code==='23505')throw new ApiError(409,'Já existe um acionamento registrado ou em andamento. Consulte o estado antes de prosseguir.')
  throw new ApiError(503,'Registro de auditoria indisponível. Nenhum processamento iniciado.')
 }
 let http:number|null=null
 let result:'done'|'failed'|'not_pending'|'unconfirmed'='unconfirmed'
 try{
  // Call the existing authenticated handler in-process, without an external HTTP round trip.
  const response=await executeWorker(new Request('https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify({ticket_id:id})}))
  http=response.status
  const current=await admin.from('clickdesk_360_work_queue').select('status,attempts').eq('ticket_id',id).single()
  if(!current.error&&current.data){
   if(current.data.status==='done'){
    const analysis=await admin.from('clickdesk_qualitative_analyses').select('id').eq('clickdesk_ticket_id',id).maybeSingle()
    if(!analysis.error&&analysis.data)result='done'
   }else if(current.data.status==='failed')result='failed'
   else if(current.data.status==='pending'&&current.data.attempts===0&&response.ok)result='not_pending'
  }
 }catch{/* A timeout or ambiguous result requires manual verification, never automatic retry. */}
 const settled=await admin.from('vision360_manual_pilot_requests').update({status:result,worker_http_status:http,finished_at:new Date().toISOString()}).eq('id',admission.data.id).eq('status','running').select('id').single()
 if(settled.error||!settled.data)return json({ticket_id:id,status:'unconfirmed',message:'Verifique a fila e a auditoria; não repita o acionamento.'},503)
 return json({ticket_id:id,status:result,worker_http_status:http},result==='unconfirmed'?503:200)
})}
