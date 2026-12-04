// Diagnostic only. Owner changes are not proof of public contribution or rating ownership.
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{}
const name=(x:unknown)=>typeof x==='string'?x.trim().normalize('NFKC').toLowerCase():x===null?null:undefined
export function auditOwnerJourney(events:unknown[],closedAt:string,complete:boolean){
 const fail=(reason:string)=>({verified:false,reason,transferCount:0,eventIds:[] as string[]})
 const end=Date.parse(closedAt)
 if(!complete||!Number.isFinite(end))return fail('history_unverified')
 const rows=events.map(obj).filter(e=>e.field==='owner').map(e=>({
  id:typeof e.id==='string'||typeof e.id==='number'?String(e.id):'',
  at:Date.parse(String(e.created_at??e.timestamp??'')),
  from:name('old' in e?e.old:e.from),to:name('new' in e?e.new:e.to)
 }))
 if(rows.some(e=>!e.id||!Number.isFinite(e.at)||e.from===undefined||e.to===undefined))return fail('owner_event_unverified')
 const before=rows.filter(e=>e.at<=end).sort((a,b)=>a.at-b.at)
 if(!before.length)return fail('owner_history_missing')
 if(new Set(before.map(e=>e.id)).size!==before.length||before.some((e,i)=>i>0&&(e.at===before[i-1].at||e.from!==before[i-1].to)))return fail('owner_chain_ambiguous')
 let previous:string|null=null,transferCount=0
 for(const e of before){
  if(e.from)previous=e.from
  if(e.to){if(previous&&previous!==e.to)transferCount++;previous=e.to}
 }
 return {verified:true,reason:'consistent_owner_chain',transferCount,eventIds:before.map(e=>e.id)}
}
export function auditDepartmentJourney(events:unknown[],closedAt:string,complete:boolean){
 const fail=(reason:string)=>({verified:false,reason,transitionCount:0,eventIds:[] as string[]})
 const end=Date.parse(closedAt)
 if(!complete||!Number.isFinite(end))return fail('history_unverified')
 const rows=events.map(obj).filter(e=>e.field==='department').map(e=>({
  id:typeof e.id==='string'||typeof e.id==='number'?String(e.id):'',
  at:Date.parse(String(e.created_at??e.timestamp??'')),
  from:name('old' in e?e.old:e.from),to:name('new' in e?e.new:e.to)
 })).filter(e=>e.at<=end||!Number.isFinite(e.at))
 if(!rows.length)return fail('department_history_missing')
 if(rows.some(e=>!e.id||!Number.isFinite(e.at)||e.from===undefined||!e.to))return fail('department_event_unverified')
 rows.sort((a,b)=>a.at-b.at)
 if(new Set(rows.map(e=>e.id)).size!==rows.length||rows.some((e,i)=>i>0&&(e.at===rows[i-1].at||e.from!==rows[i-1].to)))return fail('department_chain_ambiguous')
 return {verified:true,reason:'consistent_department_chain',transitionCount:rows.filter(e=>!!e.from&&e.from!==e.to).length,eventIds:rows.map(e=>e.id)}
}
