// Candidate for qualitative evidence validation only; never rewrites official vote timestamps.
export function exactQualitativeCutoff(d) {
 const reject=reason=>({ok:false,reason});
 const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v))?Date.parse(v):null;
 if(!d||!d.ok||!d.history_complete||d.status!=='closed')return reject('history_or_status_unverified');
 if(!d.ledger_message_found||!d.ledger_owner_matches)return reject('ledger_evidence_missing');
 if(!d.label_matches_official||!Number.isInteger(d.score)||d.score<1||d.score>5)return reject('rating_mismatch');
 const exact=stamp(d.rated_at),official=stamp(d.official_rated_at),message=stamp(d.ledger_message_timestamp),closed=stamp(d.closed_at);
 if([exact,official,message,closed].some(x=>x===null))return reject('timestamp_unverified');
 if(Math.floor(exact/60000)!==Math.floor(official/60000))return reject('rating_minute_conflict');
 if(!Array.isArray(d.rating_history)||d.rating_history.length!==1||stamp(d.rating_history[0].at)!==exact||d.rating_history[0].rating!==d.score||d.rating_history[0].sentiment!==(d.score>=4?'positive':'negative'))return reject('rating_history_ambiguous');
 if(!Array.isArray(d.transitions)||!d.transitions.length||d.transitions.some(t=>stamp(t.at)===null||t.from==='other'||t.to==='other'))return reject('status_history_unverified');
 const closures=d.transitions.filter(t=>t.is_closure).sort((a,b)=>stamp(a.at)-stamp(b.at));
 const final=closures.at(-1);
 if(!final||!final.actor_matches_official||!['user','agent','human'].includes(final.actor_type)||stamp(final.at)!==closed)return reject('final_closer_unverified');
 if(d.transitions.some(t=>t!==final&&stamp(t.at)>=closed))return reject('later_or_ambiguous_transition');
 if(!(message<=closed&&closed<exact))return reject('chronology_unverified');
 return {ok:true,cutoff:new Date(exact).toISOString(),score:d.score};
}
