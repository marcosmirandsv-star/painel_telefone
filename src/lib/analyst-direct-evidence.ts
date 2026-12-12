import {finalHumanTicket,object,text,type Person} from './clickdesk-final-owner.ts'
import {proveExactRating} from './vision360-activation/exact-time.mjs'

type Rating={ticket_id:string;analyst_id:string;team_id:string;original_label:string;sentiment:string;source_hash:string;rated_at:string}

/** Prove the original rating and final human against independent structured snapshots. */
export function proveAnalystDirectEvidence(input:{rating:Rating;people:Person[];history:{ticket:Record<string,unknown>;messages:unknown[];events:unknown[];complete:boolean};last:Record<string,unknown>}){
 const {rating,people,history,last}=input
 const original=object(history.ticket.satisfaction),latest=object(last.satisfaction)
 const official=Date.parse(rating.rated_at)
 const matchHistory=(s:Record<string,unknown>)=>Array.isArray(s.history)?s.history.map(object).filter(h=>Number.isFinite(official)&&Math.floor(Date.parse(text(h.rated_at))/60000)===Math.floor(official/60000)&&text(h.label)===rating.original_label&&text(h.sentiment)===rating.sentiment):[]
 const historyFirst=matchHistory(original),historyLast=matchHistory(latest)
 const sameHistory=historyFirst.length===1&&historyLast.length===1&&JSON.stringify(historyFirst[0])===JSON.stringify(historyLast[0])
 const historicalRating=sameHistory?historyFirst[0]:null
 const cutoff=Date.parse(text(historicalRating?.rated_at||original.rated_at))
 const closed=(v:unknown)=>['closed','resolved','solved','fechado','resolvido'].includes(text(v).toLowerCase())
 const open=(v:unknown)=>['open','opened','aberto','pending','pendente','waiting','aguardando','new','novo','in_progress','em atendimento'].includes(text(v).toLowerCase())
 const at=(v:unknown)=>Date.parse(text(object(v).created_at||object(v).timestamp))
 // Only use a historical cycle if the actual structured event history establishes
 // a closure before the original rating and a distinct subsequent reopening.
 const statusEvents=history.events.map(object).filter(e=>e.field==='status')
 const before=statusEvents.filter(e=>at(e)<cutoff).sort((a,b)=>at(b)-at(a))
 const end=before[0]
 const historical=Number.isFinite(cutoff)&&sameHistory&&history.ticket.updated_at===last.updated_at&&end&&closed(end.new??end.to)&&open(end.old??end.from)&&statusEvents.some(e=>at(e)>cutoff&&closed(e.old??e.from)&&open(e.new??e.to))
 if(historical&&rating.original_label!=='Neutro'){
  if(statusEvents.some(e=>!Number.isFinite(at(e)))||history.messages.some(e=>!Number.isFinite(at(e)))||statusEvents.filter(e=>at(e)===at(end)).length!==1)return {ok:false as const,reason:'cycle_ambiguous'}
  const reopening=statusEvents.filter(e=>at(e)<at(end)&&closed(e.old??e.from)&&open(e.new??e.to)).sort((a,b)=>at(b)-at(a))[0]
  if(reopening&&statusEvents.filter(e=>at(e)===at(reopening)).length!==1)return {ok:false as const,reason:'cycle_ambiguous'}
  const messages=history.messages.filter(m=>at(m)<cutoff),events=history.events.filter(e=>at(e)<cutoff)
  const closedAt=new Date(at(end)).toISOString()
  const cycleSatisfaction={...historicalRating,history:[historicalRating]}
  const first={...history.ticket,status:'closed',closed_at:closedAt,satisfaction:cycleSatisfaction},final={...last,status:'closed',closed_at:closedAt,satisfaction:cycleSatisfaction}
  const owner=finalHumanTicket(rating.ticket_id,messages,events,first,people,history.complete)
  const ids=(rows:unknown)=>Array.isArray(rows)?rows.map(x=>text(object(x).id)).sort():[]
  const all=ids(history.messages)
  const verified=history.complete&&all.length>0&&all.every(Boolean)&&new Set(all).size===all.length&&JSON.stringify(ids(history.ticket.messages))===JSON.stringify(all)&&JSON.stringify(ids(last.messages))===JSON.stringify(all)
  if(!owner.confirmed||owner.analyst_id!==rating.analyst_id||owner.team_id!==rating.team_id||owner.rating_timestamp_warning||!owner.message_id||!owner.occurred_at||!owner.analyst_name)return {ok:false as const,reason:'cycle_author_unverified'}
  const proof=proveExactRating({ticketId:rating.ticket_id,first,last:final,messages,events,snapshotsVerified:verified,context:{analystName:owner.analyst_name,ratedAt:new Date(official).toISOString(),originalLabel:rating.original_label,sentiment:rating.sentiment,lastMessageId:owner.message_id,lastMessageAt:owner.occurred_at,ratingHash:rating.source_hash,ledgerMatches:true,allowAdjacentClosureEvent:false}})
  if(!proof.ok)return {ok:false as const,reason:proof.reason}
  return {ok:true as const,owner,proof,historicalCycle:true,cycleStart:reopening?new Date(at(reopening)).toISOString():null}
 }
 const owner=finalHumanTicket(rating.ticket_id,history.messages,history.events,history.ticket,people,history.complete)
 if(!owner.confirmed||owner.analyst_id!==rating.analyst_id||owner.team_id!==rating.team_id||owner.satisfaction_label!==rating.sentiment||owner.rating_timestamp_warning||!owner.message_id||!owner.occurred_at||!owner.analyst_name)return {ok:false as const,reason:'authorship_unverified'}
 const ids=(rows:unknown)=>Array.isArray(rows)?rows.map(x=>text(object(x).id)).sort():[]
 const messageIds=ids(history.messages)
 const verified=history.complete&&messageIds.length>0&&messageIds.every(Boolean)&&new Set(messageIds).size===messageIds.length&&JSON.stringify(ids(history.ticket.messages))===JSON.stringify(messageIds)&&JSON.stringify(ids(last.messages))===JSON.stringify(messageIds)
 const proof=proveExactRating({ticketId:rating.ticket_id,first:history.ticket,last,messages:history.messages,events:history.events,snapshotsVerified:verified,context:{analystName:owner.analyst_name,ratedAt:new Date(rating.rated_at).toISOString(),originalLabel:rating.original_label,sentiment:rating.sentiment,lastMessageId:owner.message_id,lastMessageAt:owner.occurred_at,ratingHash:rating.source_hash,ledgerMatches:true,allowAdjacentClosureEvent:true}})
 if(!proof.ok)return {ok:false as const,reason:proof.reason}
 return {ok:true as const,owner,proof,historicalCycle:false}
}

