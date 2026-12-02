import {record,evidenceCatalogue} from './runner'
import type {PreparedEvidence} from './evidence'
import {redactText} from '../cx360-diagnostics'

const CAUSES=['human','system','other_external','mixed','inconclusive'] as const
const REACTIONS=['positive','negative','neutral','unclear'] as const
const DIMENSIONS=['clarity','empathy','service','courtesy'] as const
const STATUSES=['observed_adequate','observed_concern','not_observable'] as const
type CatalogueItem={reference_id:string;message_id:string;timestamp:string;role:'analyst'|'customer'|'context';quote:string}
const invalid=():never=>{throw Error('neutral_evidence_invalid')}
const str=(x:unknown)=>typeof x==='string'?x:''
const allowed=(x:unknown,values:readonly string[])=>typeof x==='string'&&values.includes(x)
const schemaObject=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const enumSchema=(values:readonly string[])=>({type:'string',enum:values})
export function neutralCatalogue(prepared:PreparedEvidence):CatalogueItem[]{
 const messages=new Map(prepared.messages.map(m=>[m.id,m]))
 const unsafe=new Set<string>()
 let sensitive=false
 for(const m of prepared.messages){
  if(/\[Dados de acesso omitidos\]|dados de acesso|senha|password|token|teamviewer|anydesk|certificado digital/i.test(m.text)){unsafe.add(m.id);sensitive=true;continue}
  if(sensitive&&m.authorType==='contact'){unsafe.add(m.id);continue}
  if(m.authorType!=='contact')sensitive=false
 }
 return evidenceCatalogue(prepared).flatMap(c=>{
  const m=messages.get(c.message_id)
  if(!m||m.visibility!=='public'||unsafe.has(m.id))return []
  const role:CatalogueItem['role']=c.allowed_scopes.includes('analyst_behavior')?'analyst':m.authorType==='contact'?'customer':'context'
  return [{reference_id:c.reference_id,message_id:m.id,timestamp:m.timestamp,role,quote:c.quote}]
 })
}
export function neutralSchema(catalogue:CatalogueItem[]){
 const all=catalogue.map(x=>x.reference_id),own=catalogue.filter(x=>x.role==='analyst').map(x=>x.reference_id),customer=catalogue.filter(x=>x.role==='customer').map(x=>x.reference_id)
 if(!all.length||!own.length||!customer.length||all.length>200)throw Error('neutral_catalogue_unavailable')
 const ids=(choices:string[],min:number,max:number)=>({type:'array',items:enumSchema(choices),minItems:min,maxItems:Math.min(max,choices.length)})
 return schemaObject({cause_hypothesis:enumSchema(CAUSES),confidence:enumSchema(['low','high']),customer_reaction:enumSchema(REACTIONS),rating_reason_reference:enumSchema(['none',...customer]),evidence_ids:ids(all,1,5),cx:schemaObject(Object.fromEntries(DIMENSIONS.map(k=>[k,schemaObject({status:enumSchema(STATUSES),evidence_ids:ids(own,0,3)})]))),summary:{type:'string'}})
}
export function validateNeutralReading(input:unknown,catalogue:CatalogueItem[],cutoff:string){
 const x=record(input),index=new Map(catalogue.map(c=>[c.reference_id,c])),end=Date.parse(cutoff)
 if(!Number.isFinite(end)||!allowed(x.cause_hypothesis,CAUSES)||!allowed(x.confidence,['low','high'])||!allowed(x.customer_reaction,REACTIONS))invalid()
 const refs=(value:unknown,min:number,max:number,role?:CatalogueItem['role']):string[]=>{
  if(!Array.isArray(value)||value.length<min||value.length>max||new Set(value).size!==value.length)return invalid()
  return value.map(id=>{const c=index.get(str(id));if(!c||!Number.isFinite(Date.parse(c.timestamp))||Date.parse(c.timestamp)>=end||(role&&c.role!==role))return invalid();return c.reference_id})
 }
 const evidence=refs(x.evidence_ids,1,5),cx=record(x.cx)
 const dimensions=Object.fromEntries(DIMENSIONS.map(k=>{
  const d=record(cx[k])
  if(!allowed(d.status,STATUSES))return invalid()
  const ids=refs(d.evidence_ids,d.status==='not_observable'?0:1,d.status==='not_observable'?0:3,'analyst')
  return [k,{status:str(d.status),evidence_ids:ids}]
 }))
 const reason=x.rating_reason_reference==='none'?null:refs([x.rating_reason_reference],1,1,'customer')[0]
 const summary=redactText(str(x.summary)).slice(0,700)
 if(summary.length<20)return invalid()
 return {cause_hypothesis:str(x.cause_hypothesis),confidence:str(x.confidence),customer_reaction:str(x.customer_reaction),rating_reason_reference:reason,evidence_ids:evidence,cx:dimensions,summary}
}
