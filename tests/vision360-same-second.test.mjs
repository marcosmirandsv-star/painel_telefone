import {test} from 'node:test';
import assert from 'node:assert/strict';
import {proveExactRating} from '../src/lib/vision360-activation/exact-time.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
const msg=(id,time,name="Analista Teste",authorId=42)=>({id,created_at:time,author:{name,id:authorId,type:"agent"},author_type:"agent",visibility:"public",public:true});
const at="2026-11-16T19:20:28.000Z",end="2026-11-16T19:20:31.000Z",rated="2026-11-16T19:20:59.000Z",version="2026-11-16T19:20:34.000Z";
const first={id:"demo",status:"closed",updated_at:version,closed_at:end,satisfaction:{rating:5,label:"Ótimo",sentiment:"positive",rated_at:rated,history:[{rating:5,sentiment:"positive",rated_at:rated}]}};
const input={ticketId:"demo",first,last:clone(first),context:{ledgerMatches:true,lastMessageId:"1",lastMessageAt:at,ratingHash:"fixture",ratedAt:"2026-11-16T19:20:00.000Z",analystName:"Analista Teste",originalLabel:"Ótimo",sentiment:"positive"},snapshotsVerified:true,messages:[msg("1",at)],events:[{field:"status",created_at:end,old:"open",new:"closed",actor_type:"user",actor:{name:"Analista Teste"}}]};
const cases=[
["single message",true,x=>{}],["same owner and same timestamp",true,x=>x.messages.push(msg("2",at))],["same owner reverse order",true,x=>x.messages.unshift(msg("2",at))],["same name conflicting author ID",false,x=>x.messages.push(msg("2",at,"Analista Teste",43))],["different owner at same timestamp",false,x=>x.messages.push(msg("2",at,"Outro Analista",43))],["later same owner",false,x=>x.messages.push(msg("2","2026-11-16T19:20:29.000Z"))],["later other owner",false,x=>x.messages.push(msg("2","2026-11-16T19:20:29.000Z","Outro",43))],["after rating ignored",true,x=>x.messages.push(msg("2","2026-11-16T19:21:00.000Z","Outro",43))],["earlier other owner",true,x=>x.messages.push(msg("2","2026-11-16T19:20:27.000Z","Outro",43))],["unknown timestamp blocked",false,x=>x.messages.push(msg("2","unknown"))],["wrong closing actor",false,x=>x.events[0].actor.name="Outro"],["changed rating",false,x=>x.last.satisfaction.rated_at="2026-11-16T19:20:58.000Z"],["duplicate ledger id",false,x=>x.messages.push(msg("1",at))],["no IDs same verified name",true,x=>{delete x.messages[0].author.id;const v=msg("2",at);delete v.author.id;x.messages.push(v)}],["partial ID missing",false,x=>{const v=msg("2",at);delete v.author.id;x.messages.push(v)}],["snapshot mismatch",false,x=>x.snapshotsVerified=false]];
const results=cases.map(([name,want,edit])=>{const x=clone(input);edit(x);return {name,expected:want,got:proveExactRating(x).ok}});
for (const result of results) test(result.name,()=>assert.equal(result.got,result.expected));

// Actual source shape observed on #1189948: distinct detail and explicit event instants.
test('automatic proof keeps two corroborated closure instants without relaxing author or rating',()=>{
 const x=clone(input);x.context.allowAdjacentClosureEvent=true
 x.events[0].id='verified-event';x.events[0].created_at='2026-11-16T19:20:32.000Z'
 const proof=proveExactRating(x);assert.equal(proof.ok,true);assert.equal(proof.closedAt,end);assert.equal(proof.closureEventAt,'2026-11-16T19:20:32.000Z')
 delete x.context.allowAdjacentClosureEvent;assert.equal(proveExactRating(x).ok,false)
})
test('adjacent event fails for wrong actor, automated closure, missing identity, competing event or later rating conflict',()=>{
 for(const edit of [
  x=>x.events[0].actor.name='Outro',
  x=>x.events[0].actor_type='system',
  x=>delete x.events[0].id,
  x=>x.events.push({id:'competing',field:'status',created_at:end,old:'open',new:'pending',actor_type:'user',actor:{name:'Analista Teste'}}),
  x=>x.events[0].created_at='2026-11-16T19:20:33.000Z',
  x=>{x.first.updated_at=x.last.updated_at=end},
  x=>{x.first.satisfaction.rated_at=x.last.satisfaction.rated_at=x.events[0].created_at;x.first.satisfaction.history[0].rated_at=x.last.satisfaction.history[0].rated_at=x.events[0].created_at},
 ]){const x=clone(input);x.context.allowAdjacentClosureEvent=true;x.events[0].id='verified-event';x.events[0].created_at='2026-11-16T19:20:32.000Z';edit(x);assert.equal(proveExactRating(x).ok,false)}
})
