import {withModelFallback} from './vision360-activation/model-fallback.ts'
import {generateProfessionalReading} from './vision360-activation/professional-feedback.ts'
import type {PreparedEvidence} from './vision360-activation/evidence.ts'

const availability=(status:number)=>[500,502,503,504].includes(status)
class AvailabilityError extends Error {
 constructor(status:number,readonly canSwitch:boolean){super('professional_provider_http_'+status)}
}

/** At most three distinct Gemini requests per reserved reading, no ambiguous replay. */
export async function generateAnalystProfessionalReading(prepared:PreparedEvidence,key:string,primary:string,transport:typeof fetch,deadline:number){
 const requestOnce=async(url:string,apiKey:string,body:string,fetcher:typeof fetch,end:number)=>{
  const remaining=end-Date.now()
  if(remaining<1000)throw Error('professional_timeout')
  const response=await fetcher(url,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':apiKey},signal:AbortSignal.timeout(Math.min(90000,remaining)),body})
  if(response.ok)return response
  const status=response.status,header=response.headers.get('retry-after')
  await response.body?.cancel().catch(()=>{})
  const delay=header===null?1000:Number.isFinite(Number(header))?Math.max(1000,Number(header)*1000):Math.max(1000,Date.parse(header)-Date.now())
  const canSwitch=availability(status)&&Number.isFinite(delay)&&delay<=5000&&end-Date.now()>delay+1000
  if(canSwitch)await new Promise(resolve=>setTimeout(resolve,delay))
  throw new AvailabilityError(status,canSwitch)
 }
 const result=await withModelFallback(primary,model=>generateProfessionalReading(prepared,key,model,transport,deadline,requestOnce,true),error=>error instanceof AvailabilityError&&error.canSwitch)
 return {feedback:result.value,model:result.model}
}
