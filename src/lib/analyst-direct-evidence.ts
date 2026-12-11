import {finalHumanTicket,object,text,type Person} from './clickdesk-final-owner.ts'
import {proveExactRating} from './vision360-activation/exact-time.mjs'

type Rating={ticket_id:string;analyst_id:string;team_id:string;original_label:string;sentiment:string;source_hash:string;rated_at:string}

/** Prove the original rating and final human against independent structured snapshots. */
export function proveAnalystDirectEvidence(input:{rating:Rating;people:Person[];history:{ticket:Record<string,unknown>;messages:unknown[];events:unknown[];complete:boolean};last:Record<string,unknown>}){
 const {rating,people,history,last}=input
 const owner=finalHumanTicket(rating.ticket_id,history.messages,history.events,history.ticket,people,history.complete)
 if(!owner.confirmed||owner.analyst_id!==rating.analyst_id||owner.team_id!==rating.team_id||owner.satisfaction_label!==rating.sentiment||owner.rating_timestamp_warning||!owner.message_id||!owner.occurred_at||!owner.analyst_name)return {ok:false as const,reason:'authorship_unverified'}
 const ids=(rows:unknown)=>Array.isArray(rows)?rows.map(x=>text(object(x).id)).sort():[]
 const messageIds=ids(history.messages)
 const verified=history.complete&&messageIds.length>0&&messageIds.every(Boolean)&&new Set(messageIds).size===messageIds.length&&JSON.stringify(ids(history.ticket.messages))===JSON.stringify(messageIds)&&JSON.stringify(ids(last.messages))===JSON.stringify(messageIds)
 const proof=proveExactRating({ticketId:rating.ticket_id,first:history.ticket,last,messages:history.messages,events:history.events,snapshotsVerified:verified,context:{analystName:owner.analyst_name,ratedAt:new Date(rating.rated_at).toISOString(),originalLabel:rating.original_label,sentiment:rating.sentiment,lastMessageId:owner.message_id,lastMessageAt:owner.occurred_at,ratingHash:rating.source_hash,ledgerMatches:true,allowAdjacentClosureEvent:true}})
 if(!proof.ok)return {ok:false as const,reason:proof.reason}
 return {ok:true as const,owner,proof}
}
