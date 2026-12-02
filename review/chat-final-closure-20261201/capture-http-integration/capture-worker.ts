import {captureFailure} from '../capture-http-error-v2.mjs'

export type ClaimedUnit={jobId:string;key:string;path:string;token:string;attempt:number}
/** Storage must claim atomically and accept writes only for the current unexpired token. */
export interface CaptureStore {
 claim():Promise<ClaimedUnit|null>
 complete(unit:ClaimedUnit,payload:unknown):Promise<boolean>
 retry(unit:ClaimedUnit,failure:{status:number|null;retryAfterSeconds:number|null;terminal:boolean}):Promise<boolean>
}
export async function runCaptureUnit(store:CaptureStore,fetchPart:(path:string,signal:AbortSignal)=>Promise<unknown>){
 const unit=await store.claim()
 if(!unit)return {status:'idle' as const}
 if(!Number.isSafeInteger(unit.attempt)||unit.attempt<1||unit.attempt>5)throw Error('invalid_claim_attempt')
 try {
  const payload=await fetchPart(unit.path,AbortSignal.timeout(60000))
  if(payload===null||typeof payload!=='object')throw Error('invalid_source_payload')
  const accepted=await store.complete(unit,payload)
  return {status:accepted?'checkpointed' as const:'stale' as const,key:unit.key}
 }catch(error){
  console.warn('clickdesk_capture_unit',error instanceof Error&&['AbortError','TimeoutError','SyntaxError'].includes(error.name)?error.name:'operation_failed')
  const failure=captureFailure(error,unit.attempt)
  // Safe metadata only. Never include response body or request headers.
  console.warn('clickdesk_capture_unit_result',JSON.stringify({job_id:unit.jobId,task_key:unit.key,attempt:unit.attempt,http_status:failure.status,terminal:failure.terminal}))
  const accepted=await store.retry(unit,failure)
  return {status:accepted?(failure.terminal?'exhausted' as const:'retry' as const):'stale' as const,key:unit.key}
 }
}
