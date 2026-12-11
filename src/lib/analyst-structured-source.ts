import {readStructuredAuditMessages,maskAuditText} from './neutral-audit-transcript'
/** Compare complete structured snapshots, not the provider's formatted transcript. */
export function verifiedAnalystStructuredSource(first:unknown,last:unknown,history:unknown[],ticket:string){
 const a=readStructuredAuditMessages(first,ticket),b=readStructuredAuditMessages(last,ticket)
 const paginated=readStructuredAuditMessages({id:ticket,messages:history},ticket)
 const ordered=(rows:typeof a)=>[...rows].sort((x,y)=>x.id.localeCompare(y.id))
 if(JSON.stringify(ordered(a))!==JSON.stringify(ordered(b))||JSON.stringify(ordered(a))!==JSON.stringify(ordered(paginated)))throw Error('structured_content_changed')
 const messages=ordered(a).map(m=>({...m,author:maskAuditText(m.author),text:maskAuditText(m.text)})).sort((x,y)=>x.createdAt.localeCompare(y.createdAt)||x.id.localeCompare(y.id))
 return {messages,transcript:JSON.stringify(messages),referenceComparison:{all_reference_messages_equivalent:true}}
}
