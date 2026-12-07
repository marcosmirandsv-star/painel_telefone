export async function requestNeutralAuditModel(
 url:string,key:string,body:string,transport:typeof fetch=fetch
):Promise<Response>{
 for(let attempt=0;attempt<2;attempt++){
  let response:Response
  try{
   response=await transport(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},signal:AbortSignal.timeout(180000),body})
  }catch(error){
   if(attempt===0&&error instanceof Error&&['TimeoutError','TypeError'].includes(error.name))continue
   throw error
  }
  if(response.ok)return response
  if(attempt===0&&[502,503,504].includes(response.status))continue
  throw Error('provider_http_'+response.status)
 }
 throw Error('provider_unavailable')
}
