export async function requestNeutralAuditModel(
 url:string,key:string,body:string,transport:typeof fetch=fetch,
 deadline:number=Date.now()+120000
):Promise<Response>{
 for(let attempt=0;attempt<2;attempt++){
  const remaining=deadline-Date.now()
  if(remaining<1000)throw Error('provider_unavailable')
  let response:Response
  try{
   response=await transport(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:AbortSignal.timeout(Math.min(90000,remaining)),body})
  }catch(error){
   // A transport timeout may already have incurred provider work. Do not replay it.
   throw Error('provider_unavailable')
  }
  if(response.ok)return response
  const status=response.status
  const retryAfter=response.headers.get('retry-after')
  await response.body?.cancel().catch(()=>{})
  if(attempt===0&&[502,503,504].includes(status)){
   const seconds=retryAfter===null?1:Number(retryAfter)
   const delay=Number.isFinite(seconds)?Math.max(1000,seconds*1000):Math.max(1000,Date.parse(retryAfter!)-Date.now())
   if(Number.isFinite(delay)&&delay<=5000&&deadline-Date.now()>delay+1000){
    await new Promise(resolve=>setTimeout(resolve,delay))
    continue
   }
  }
  throw Error('provider_http_'+status)
 }
 throw Error('provider_unavailable')
}
