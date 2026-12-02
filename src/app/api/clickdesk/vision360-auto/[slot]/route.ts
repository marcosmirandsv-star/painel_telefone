import {adminClient} from '@/lib/integration-server'
import {isCxCron} from '@/lib/cx360-diagnostics-server'
import {POST as executeWorker} from '../../vision360-worker/route'
export const runtime='nodejs'
export const dynamic='force-dynamic'
export const maxDuration=300
const IDS=['1095970','1096736','1097741','1098478','1098557','1098046'] as const
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
export async function GET(request:Request,{params}:{params:Promise<{slot:string}>}){
 if(!isCxCron(request))return json({error:'unauthorized'},401)
 if(process.env.VERCEL_ENV!=='production'||process.env.NEXT_PUBLIC_SUPABASE_URL!=='https://qmetbydkepfdgfqkdkai.supabase.co')return json({error:'production_only'},403)
 const {slot}=await params
 if(!/^[1-6]$/.test(slot))return json({error:'scope_invalid'},400)
 if(Date.now()>=Date.parse('2026-12-10T00:00:00Z'))return json({status:'expired'})
 const id=IDS[Number(slot)-1],secret=process.env.CRON_SECRET
 if(!secret)return json({error:'configuration_unavailable'},503)
 const admin=adminClient()
 const admitted=await admin.rpc('admit_vision360_auto_six_20261202',{p_ticket:id})
 if(admitted.error)return json({error:'admission_unavailable'},503)
 if(admitted.data!==true)return json({ticket_id:id,status:'not_admitted'})
 let status:'done'|'stopped'='stopped',http:number|null=null
 try{
  const result=await executeWorker(new Request('https://painel-telefone.vercel.app/api/clickdesk/vision360-worker',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({ticket_id:id})}))
  http=result.status
  const [queue,analysis]=await Promise.all([
   admin.from('clickdesk_360_work_queue').select('status,attempts,lease_token').eq('ticket_id',id).single(),
   admin.from('clickdesk_qualitative_analyses').select('id,validation_status,analysis').eq('clickdesk_ticket_id',id).single()
  ])
  if(result.ok&&!queue.error&&!analysis.error&&queue.data?.status==='done'&&queue.data.attempts===1&&queue.data.lease_token===null&&analysis.data?.validation_status==='pending'&&analysis.data.analysis?.exclusion_eligible===false&&analysis.data.analysis?._source_coverage?.exact_rating_at&&analysis.data.analysis?._two_independent_readings===true&&analysis.data.analysis?._readings_agreed===true)status='done'
 }catch{/* Stop on any uncertain outcome. No automatic retry. */}
 const settled=await admin.from('vision360_auto_six_requests').update({status,worker_http_status:http,finished_at:new Date().toISOString()}).eq('ticket_id',id).eq('status','running').select('ticket_id').single()
 if(settled.error||!settled.data)return json({ticket_id:id,status:'unconfirmed'},503)
 return json({ticket_id:id,status,worker_http_status:http},status==='done'?200:503)
}
