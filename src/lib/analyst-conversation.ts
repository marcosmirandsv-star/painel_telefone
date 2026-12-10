import {maskAccessExchange} from './vision360-activation/access-redaction.ts'
import {maskAuditText,parseAuditMessages} from './neutral-audit-transcript.ts'

export type ConversationMessage={id:string;time:string;author:string;kind:'customer'|'assistant'|'analyst'|'system'|'unknown';text:string;internal:boolean;attachmentCount:number|null}
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{}
const str=(v:unknown)=>typeof v==='string'?v:''
const label=(v:unknown)=>str(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()
const format=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
function plain(text:string){
 // React renders this as text, never as HTML. Only observed presentation tags are transformed.
 return maskAuditText(text.replace(/<span class="ql-font-monospace">([^<>]*)<\/span>/gi,'$1').replace(/<\/?p>/gi,'\n').replace(/<br\s*\/?>/gi,'\n').replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#160|#62|#60|#38|#34);/gi,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' ','&#39;':"'",'&#160;':' ','&#62;':'>','&#60;':'<','&#38;':'&','&#34;':'"'}[x.toLowerCase()]??x)).trim())
}
export function conversationFromDetail(value:unknown,ticket:string):ConversationMessage[]|null{
 const raw=record(value),detail=record(raw.ticket??raw.data??raw)
 if(String(detail.id)!==ticket||!Array.isArray(detail.messages)||!detail.messages.length)return null
 const messages:Array<ConversationMessage&{at:number}>=[],seen=new Set<string>()
 for(const rawMessage of detail.messages){
  const m=record(rawMessage),a=record(m.author),id=String(m.id??''),author=str(m.author)||str(a.name)||str(m.author_name)
  const type=label(m.author_type??a.type),visibility=label(m.visibility),at=Date.parse(str(m.created_at??m.timestamp))
  const body=m.body??m.content??m.text
  if(!id||seen.has(id)||!author||!type||!visibility||!Number.isFinite(at)||typeof body!=='string')return null
  seen.add(id)
  const internal=['private','internal'].includes(visibility)||m.public===false||m.is_public===false
  const kind:ConversationMessage['kind']=['contact','customer','client'].includes(type)?'customer':['ai','assistant','bot'].includes(type)||m.is_bot===true||a.is_bot===true?'assistant':['agent','human','user'].includes(type)?'analyst':type==='system'?'system':'unknown'
  messages.push({id,time:format.format(new Date(at)),author:maskAuditText(author),kind,internal,text:plain(body),attachmentCount:Array.isArray(m.attachments)?m.attachments.length:null,at})
 }
 // Stable timestamp ordering; ties retain source order, repeated messages are never removed.
 return maskAccessExchange(messages.sort((a,b)=>a.at-b.at).map(({at,...message})=>message),m=>m.kind==='customer',m=>m.kind==='unknown')
}
export function conversationFromTranscript(payload:unknown):ConversationMessage[]|null{
 const source=record(payload)
 const values=[typeof payload==='string'?payload:'',str(source.transcript),str(source.text),str(record(source.data).transcript),str(record(source.data).text)].filter(Boolean)
 const unique=[...new Set(values.filter(v=>parseAuditMessages(v).length>0))]
 if(unique.length!==1)return null
 const parsed=parseAuditMessages(unique[0])
 return maskAccessExchange<ConversationMessage>(parsed.map(m=>({id:m.id,time:m.time,author:maskAuditText(m.author.replace(/ \[nota interna\]$/i,'')),kind:'unknown',internal:/ \[nota interna\]$/i.test(m.author),text:plain(m.text),attachmentCount:null})),()=>false,()=>true)
}

/** The stored analysis snapshot contains only the redacted public text before the rating. */
export function conversationFromVerifiedMessages(messages:import('./vision360-activation/evidence.ts').PilotMessage[]):ConversationMessage[]{
 return maskAccessExchange(messages,m=>['contact','customer','client'].includes(m.authorType)).map(m=>({id:m.id,time:format.format(new Date(m.timestamp)),author:maskAuditText(m.authorName),kind:['contact','customer','client'].includes(m.authorType)?'customer':['ai','assistant','bot'].includes(m.authorType)?'assistant':['agent','human','user'].includes(m.authorType)?'analyst':m.authorType==='system'?'system':'unknown',internal:false,text:m.text,attachmentCount:null}))
}
