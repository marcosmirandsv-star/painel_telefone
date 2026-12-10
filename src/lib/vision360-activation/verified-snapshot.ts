import {createHash} from 'node:crypto'
import type {Context,readEvidence} from './runner.ts'
import type {PilotMessage} from './evidence.ts'
type Evidence=Awaited<ReturnType<typeof readEvidence>>
const hash=(text:string)=>createHash('sha256').update(text).digest('hex')
const record=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{}
export const transientProfessionalFailure=(code:string)=>/^(professional_provider_http_(429|500|502|503|504)|provider_timeout|professional_timeout)$/.test(code)
export const professionalRetryDelay=(code:string,attempts:number)=>Math.max(code.endsWith('_429')?30:5,attempts===2?15:5)*60000
/** Only the redacted public text available to the approved professional prompt is retained. */
export function encodeVerifiedSnapshot(evidence:Evidence,context:Context){
 if(!context.ledgerMatches||!context.exact||!evidence.prepared.ready||evidence.gaps.length||evidence.coverage.mode!=='snapshot_verified'||!evidence.coverage.text_only||evidence.coverage.rating_hash!==context.exact.ratingHash||evidence.prepared.cutoff!==context.exact.cutoff||evidence.coverage.version!==context.exact.sourceVersion)throw Error('professional_snapshot_invalid')
 // The existing evidence reader already masks credentials, identifiers, links and emails.
 // Conservatively mask a customer's immediate answer to a credential-bearing message.
 let awaitingSensitiveReply=false
 const messages=evidence.prepared.messages.filter(m=>m.visibility==='public').map(m=>{
  const customer=['contact','customer','client'].includes(m.authorType)
  const sensitive=m.text.includes('[Dados de acesso omitidos]')
  const body=customer&&awaitingSensitiveReply?'[Resposta a possível solicitação de acesso omitida]':m.text
  if(customer)awaitingSensitiveReply=false
  else awaitingSensitiveReply=sensitive
  return {...m,authorName:customer?'Cliente':m.authorName,text:body}
 })
 const transcript=JSON.stringify(messages)
 if(transcript.length>1000000)throw Error('professional_snapshot_too_large')
 return {transcript_text:transcript,transcript_hash:hash(transcript),coverage:evidence.coverage}
}
export function decodeVerifiedSnapshot(raw:unknown,context:Context,ledgerVersion:string):Evidence{
 const s=record(raw),exact=context.exact,coverage=record(s.coverage)
 if(!exact||!context.ledgerMatches||s.ledger_version!==ledgerVersion||s.source_hash!==exact.ratingHash||s.last_message_id!==exact.lastMessageId||Date.parse(String(s.last_public_at))!==Date.parse(exact.lastMessageAt)||s.source_version!==exact.sourceVersion||s.exact_rated_at!==exact.cutoff||s.closed_at!==exact.closedAt||!(Date.parse(String(s.expires_at))>Date.now())||coverage.version!==exact.sourceVersion||coverage.rating_hash!==exact.ratingHash||coverage.exact_rating_at!==exact.cutoff||coverage.exact_closed_at!==exact.closedAt||coverage.mode!=='snapshot_verified'||coverage.text_only!==true||coverage.partial!==true||coverage.exhaustive!==false||typeof s.transcript_text!=='string'||s.transcript_text.length>1000000||hash(s.transcript_text)!==s.transcript_hash)throw Error('professional_snapshot_invalid')
 const parsed:unknown=JSON.parse(s.transcript_text)
 if(!Array.isArray(parsed)||!parsed.length)throw Error('professional_snapshot_invalid')
 const seen=new Set<string>()
 for(const value of parsed){
  const m=record(value)
  if(typeof m.id!=='string'||!m.id||seen.has(m.id)||m.visibility!=='public'||typeof m.authorName!=='string'||typeof m.authorType!=='string'||typeof m.text!=='string'||!Number.isFinite(Date.parse(String(m.timestamp)))||Date.parse(String(m.timestamp))>=Date.parse(exact.cutoff))throw Error('professional_snapshot_invalid')
  seen.add(m.id)
 }
 const messages=parsed as PilotMessage[]
 const own=messages.some(m=>['agent','human'].includes(m.authorType)&&m.authorName.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR')===context.analystName.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR'))
 if(!own)throw Error('professional_snapshot_invalid')
 return {prepared:{ready:true,shouldCallGemini:true,gaps:[],messages,analystName:context.analystName,cutoff:exact.cutoff},gaps:[],coverage:s.coverage as Evidence['coverage']}
}
