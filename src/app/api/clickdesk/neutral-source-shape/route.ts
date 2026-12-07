import {ApiError,authorizeClickDeskSessionClient,handle,json} from '@/lib/chat-integration-server'
export const runtime='nodejs'
const allowed=new Set(['1135165','1136047','1137819'])
function shape(value:unknown,depth=0):unknown{
 if(value===null)return 'null'
 if(typeof value==='string')return {type:'string',length:value.length}
 if(Array.isArray(value))return {type:'array',length:value.length,first:depth<5?shape(value[0],depth+1):null}
 if(typeof value==='object'){
  if(depth>=5)return {type:'object',keys:Object.keys(value)}
  return Object.fromEntries(Object.entries(value).slice(0,40).map(([k,v])=>[k,shape(v,depth+1)]))
 }
 return typeof value
}
export async function GET(request:Request){return handle(async()=>{
 if(process.env.VERCEL_ENV!=='preview')throw new ApiError(404,'Diagnóstico indisponível.')
 const access=await authorizeClickDeskSessionClient(request)
 if(!access.isManagement)throw new ApiError(403,'Acesso reservado à gestão.')
 const params=new URL(request.url).searchParams
 const ticket=params.get('ticket_id')
 if(params.size!==1||!ticket||!allowed.has(ticket))throw new ApiError(400,'Ticket não autorizado para diagnóstico.')
 const key=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
 if(!key||!account)throw new ApiError(503,'Fonte indisponível.')
 const results=[]
 for(const suffix of ['/transcript','']){
  const response=await fetch('https://api.desk.click.app/api/v1/tickets/'+ticket+suffix,{
   headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(25000),
  })
  const raw=await response.text()
  let payload:unknown
  try{payload=JSON.parse(raw)}catch{payload=raw}
  results.push({suffix,status:response.status,content_type:response.headers.get('content-type'),bytes:raw.length,shape:shape(payload)})
 }
 return json({ticket_id:ticket,results})
})}
