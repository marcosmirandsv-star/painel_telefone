import {ApiError} from '@/lib/chat-integration-server'
import {buildStructuredAuditSource,compareAuditReference} from './neutral-audit-transcript'

export async function loadNeutralAuditSource(ticket:string){
 const key=process.env.CLICKDESK_API_KEY?.trim(),account=process.env.CLICKDESK_ACCOUNT_ID?.trim()
 if(!key||!account)throw new ApiError(503,'ClickDesk indisponível para auditoria.')
 const load=async(suffix:string)=>{
  const response=await fetch('https://api.desk.click.app/api/v1/tickets/'+encodeURIComponent(ticket)+suffix,{
   headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(25000),
  })
  if(!response.ok)throw Error('source_http_'+response.status)
  const body=await response.text()
  try{return JSON.parse(body)}catch{if(suffix==='/transcript'&&response.headers.get('content-type')?.includes('text/plain'))return body;throw Error('transcript_shape_unverified')}
 }
 try{
  const [payload,reference]=await Promise.all([load(''),load('/transcript')])
  return {...buildStructuredAuditSource(payload,reference,ticket),referenceComparison:compareAuditReference(payload,reference,ticket)}
 }catch{
  throw new ApiError(503,'Não foi possível comprovar a integridade da conversa do ClickDesk. Auditoria não executada.')
 }
}

export async function loadNeutralAuditTranscript(ticket:string){
 return (await loadNeutralAuditSource(ticket)).transcript
}
