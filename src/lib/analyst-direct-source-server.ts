import 'server-only'
import {readTicketHistory} from './clickdesk-final-owner-server'
import {object,text,type Person} from './clickdesk-final-owner'
import {proveAnalystDirectEvidence} from './analyst-direct-evidence'
import {verifiedAnalystStructuredSource} from './analyst-structured-source'

type Rating={ticket_id:string;analyst_id:string;team_id:string;original_label:string;sentiment:string;source_hash:string;rated_at:string}
/** Read-only source verification. Never changes the consolidated ledger. */
export async function verifyAnalystDirectSource(rating:Rating,people:Person[]){
 const key=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
 if(!key||!account)throw Error('source_unavailable')
 const get=async(path:string)=>{
  const response=await fetch('https://api.desk.click.app/api/v1'+path,{headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw Error('source_unavailable')
  const value=await response.text();try{return JSON.parse(value)}catch{return value}
 }
 const history=await readTicketHistory(rating.ticket_id,get)
 const raw=object(await get('/tickets/'+encodeURIComponent(rating.ticket_id)))
 const last=object(raw.ticket||raw.data||raw)
 if(text(last.id)!==rating.ticket_id)return {ok:false as const,reason:'ticket_mismatch'}
 const verified=proveAnalystDirectEvidence({rating,people,history,last})
 if(!verified.ok)return verified
 return {...verified,structuredSource:()=>{const source=verifiedAnalystStructuredSource(history.ticket,last,history.messages,rating.ticket_id);if(!verified.historicalCycle)return source;const start=verified.cycleStart?Date.parse(verified.cycleStart):null;const messages=source.messages.filter(m=>Date.parse(m.createdAt)<Date.parse(verified.proof.cutoff)&&(start===null||Date.parse(m.createdAt)>=start));return {...source,messages,transcript:JSON.stringify(messages)}}}
}

