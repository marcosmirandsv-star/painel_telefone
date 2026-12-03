// Status event contract reused from vision360-activation/exact-time.mjs.
const obj=(x:unknown):Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{}
const norm=(x:unknown)=>typeof x==='string'?x.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR'):''
const at=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(x)?Date.parse(x):NaN
const closed=(x:unknown)=>['closed','resolved','solved','fechado','resolvido'].includes(norm(x))
const known=(x:unknown)=>closed(x)||['open','opened','aberto','pending','pendente','waiting','aguardando','new','novo','in_progress','em atendimento'].includes(norm(x))
export function matchOfficialRating(satisfaction:unknown,votes:readonly {rated_at:string;original_label:string}[]):boolean {
 if(votes.length!==1)return false
 const source=obj(satisfaction),rated=at(source.rated_at??source.created_at),official=at(votes[0].rated_at)
 const label=norm(source.label)
 return Number.isFinite(rated)&&rated===official&&(!label||label===norm(votes[0].original_label))
}
export function proveAuditClosure(ticket:unknown,events:unknown,complete:boolean){
 const fail=(reason:string)=>({verified:false as const,kind:'inconclusive' as const,reason})
 const t=obj(ticket),s=obj(t.satisfaction),end=at(t.closed_at),rated=at(s.rated_at)
 if(!complete||!closed(t.status)||!Number.isFinite(end)||!Number.isFinite(rated)||end>=rated)return fail('snapshot_or_chronology_unverified')
 if(typeof s.rating!=='number'||!Number.isInteger(s.rating)||s.rating<1||s.rating>5||!['positive','negative','neutral'].includes(norm(s.sentiment)))return fail('rating_value_unverified')
 if(!Array.isArray(s.history)||s.history.length!==1||at(obj(s.history[0]).rated_at??obj(s.history[0]).created_at??obj(s.history[0]).timestamp)!==rated||obj(s.history[0]).rating!==s.rating||obj(s.history[0]).sentiment!==s.sentiment)return fail('rating_history_ambiguous')
 if(!Array.isArray(events))return fail('events_missing')
 const rows=events.map(obj).filter(e=>e.field==='status')
 const time=(e:Record<string,unknown>)=>at(e.created_at??e.timestamp)
 if(!rows.length||rows.some(e=>!Number.isFinite(time(e))||!known(e.old??e.from)||!known(e.new??e.to)))return fail('status_history_unverified')
 const ordered=rows.slice().sort((a,b)=>time(a)-time(b))
 if(ordered.some((e,i)=>i>0&&(time(e)===time(ordered[i-1])||closed(e.old??e.from)!==closed(ordered[i-1].new??ordered[i-1].to))))return fail('status_chain_ambiguous')
 const reopenings=ordered.filter(e=>closed(e.old??e.from)&&!closed(e.new??e.to))
 const cycleStart=reopenings.length?time(reopenings[reopenings.length-1]):at(t.created_at)
 if(!Number.isFinite(cycleStart)||cycleStart>=end)return fail('cycle_start_unverified')
 const final=rows.filter(e=>closed(e.new??e.to)&&!closed(e.old??e.from)).sort((a,b)=>time(a)-time(b)).at(-1)
 if(!final||time(final)!==end||rows.some(e=>e!==final&&time(e)>=end))return fail('closure_unverified')
 const actorType=norm(final.actor_type),actor= obj(final.actor)
 const actorName=norm(actor.name??final.actor)
 const id=final.id
 const eventId=typeof id==='string'||typeof id==='number'?String(id):''
 if(!eventId)return fail('closure_event_id_missing')
 if(actorType==='ai'&&actorName)return {verified:true as const,kind:'ai' as const,reason:'explicit_ai_status_event',actorName,eventId,cycleStartedAt:new Date(cycleStart).toISOString(),reopeningCount:reopenings.length,closedAt:new Date(end).toISOString(),ratedAt:new Date(rated).toISOString()}
 if(!['user','agent','human'].includes(actorType)||!actorName||actor.is_bot===true||final.is_bot===true)return fail('closure_actor_type_unverified')
 return {verified:true as const,kind:'human_candidate' as const,reason:'explicit_human_status_event',actorName,eventId,cycleStartedAt:new Date(cycleStart).toISOString(),reopeningCount:reopenings.length,closedAt:new Date(end).toISOString(),ratedAt:new Date(rated).toISOString()}
}
