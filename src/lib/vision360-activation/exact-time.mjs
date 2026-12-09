// Pure proof for the existing authorized executor; no writes or provider calls.
export function proveExactRating(input) {
 const fail=reason=>({ok:false,reason});
 const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)?x:{};
 const norm=x=>typeof x==='string'?x.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR'):'';
 const at=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
 const closed=x=>['closed','resolved','solved','fechado','resolvido'].includes(norm(x));
 const known=x=>closed(x)||['open','opened','aberto','pending','pendente','waiting','aguardando','new','novo','in_progress','em atendimento'].includes(norm(x));
 const first=obj(input.first),last=obj(input.last),c=obj(input.context),s=obj(first.satisfaction),s2=obj(last.satisfaction);
 if(!input.snapshotsVerified||String(first.id)!==input.ticketId||String(last.id)!==input.ticketId||!closed(first.status)||!closed(last.status))return fail('snapshot_unverified');
 if(at(first.updated_at)===null||first.updated_at!==last.updated_at||!c.ledgerMatches||!c.lastMessageId||!c.ratingHash)return fail('version_or_ledger_unverified');
 if(![1,2,3,4,5].includes(s.rating)||s.rating!==s2.rating||norm(s.label)!==norm(c.originalLabel)||norm(s.label)!==norm(s2.label)||s.sentiment!==c.sentiment||s.sentiment!==s2.sentiment||s.sentiment!==(s.rating>=4?'positive':'negative'))return fail('rating_conflict');
 const exact=at(s.rated_at),official=at(c.ratedAt),end=at(first.closed_at),message=at(c.lastMessageAt);
 if([exact,official,end,message].some(v=>v===null)||exact!==at(s2.rated_at)||end!==at(last.closed_at)||Math.floor(exact/60000)!==Math.floor(official/60000))return fail('rating_time_conflict');
 const history=x=>Array.isArray(x.history)&&x.history.length===1&&at(x.history[0].rated_at??x.history[0].created_at??x.history[0].timestamp)===exact&&x.history[0].rating===s.rating&&x.history[0].sentiment===s.sentiment;
 if(!history(s)||!history(s2))return fail('rating_history_ambiguous');
 if(!Array.isArray(input.events)||!Array.isArray(input.messages))return fail('collections_unverified');
 const events=input.events.map(obj).filter(e=>e.field==='status');
 if(!events.length||events.some(e=>at(e.created_at??e.timestamp)===null||!known(e.old??e.from)||!known(e.new??e.to)))return fail('status_history_unverified');
 const time=e=>at(e.created_at??e.timestamp);
 const final=events.filter(e=>closed(e.new??e.to)&&!closed(e.old??e.from)).sort((a,b)=>time(a)-time(b)).at(-1);
 // The automatic path may corroborate the observed ClickDesk representation:
 // closed_at is stored one second before the single explicit closure event.
 // Preserve both exact instants; never infer a closer or allow intervening events.
 const closureEventAt=final?time(final):null;
 const adjacent=c.allowAdjacentClosureEvent===true&&closureEventAt===end+1000&&closureEventAt<exact&&at(first.updated_at)>=closureEventAt&&
  Boolean(final.id)&&final.is_bot!==true&&obj(final.actor).is_bot!==true;
 if(!final||!(closureEventAt===end||adjacent)||!['user','agent','human'].includes(norm(final.actor_type))||norm(obj(final.actor).name??final.actor)!==norm(c.analystName)||events.some(e=>e!==final&&time(e)>=end))return fail('closure_unverified');
 const rows=input.messages.map(obj),m=rows.filter(v=>String(v.id)===c.lastMessageId);
 const author=v=>norm(typeof v.author==='string'?v.author:obj(v.author).name??v.author_name);
 const human=v=>['agent','human'].includes(norm(v.author_type??obj(v.author).type))&&norm(v.visibility)==='public'&&v.public!==false&&v.is_public!==false&&v.is_bot!==true&&obj(v.author).is_bot!==true;
 if(m.length!==1||!human(m[0])||author(m[0])!==norm(c.analystName)||at(m[0].created_at??m[0].timestamp)!==message||!(message<=end&&end<exact))return fail('message_or_chronology_unverified');
 // The source records messages at finite timestamp precision. A same-time
 // cluster from the verified closing analyst is not an authorship conflict.
 // Never infer intra-cluster ordering from message IDs. A different author,
 // conflicting author identifier, or any strictly later human still blocks.
 const authorId=v=>{const raw=v.author_id??obj(v.author).id;return typeof raw==='string'||typeof raw==='number'?String(raw):''};
 const tied=rows.filter(v=>human(v)&&String(v.id)!==c.lastMessageId&&at(v.created_at??v.timestamp)===message);
 const sameAuthor=v=>author(v)===norm(c.analystName)&&(!authorId(v)&&!authorId(m[0])||!!authorId(v)&&authorId(v)===authorId(m[0]));
 if(rows.some(v=>at(v.created_at??v.timestamp)===null)||tied.some(v=>!sameAuthor(v))||rows.some(v=>human(v)&&at(v.created_at??v.timestamp)>message&&at(v.created_at??v.timestamp)<exact))return fail('last_human_unverified');
 return {ok:true,cutoff:new Date(exact).toISOString(),closedAt:new Date(end).toISOString(),closureEventAt:new Date(closureEventAt).toISOString(),lastMessageAt:new Date(message).toISOString(),sourceVersion:first.updated_at,ratingHash:c.ratingHash,score:s.rating};
}
