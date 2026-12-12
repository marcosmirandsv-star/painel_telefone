import {test} from 'node:test'
import assert from 'node:assert/strict'
import {proveAnalystDirectEvidence} from '../src/lib/analyst-direct-evidence.ts'
import {runAnalystOnDemand,type OnDemandDependencies} from '../src/lib/analyst-on-demand.ts'
import {readFileSync} from 'node:fs'

function fixture(){
 const msg={id:'1',created_at:'2026-12-11T14:20:10.000Z',author_type:'agent',author:{id:4,name:'Jo�o Pedro Vianey'},visibility:'public',body:'Conversa'}
 const satisfaction={rating:5,label:'�timo',sentiment:'positive',rated_at:'2026-12-11T14:20:59.000Z',history:[{rating:5,sentiment:'positive',rated_at:'2026-12-11T14:20:59.000Z'}]}
 const first={id:'1157713',status:'closed',updated_at:'2026-12-11T14:21:00.000Z',closed_at:'2026-12-11T14:20:30.000Z',satisfaction,messages:[msg]}
 const rating={ticket_id:'1157713',analyst_id:'analyst',team_id:'team',original_label:'�timo',sentiment:'positive',source_hash:'a'.repeat(64),rated_at:'2026-12-11T14:20:00.000Z'}
 return {rating,people:[{id:'analyst',name:'Jo�o Pedro Vianey',team_id:'team'}],history:{ticket:first,messages:[msg],events:[{id:'close',field:'status',created_at:'2026-12-11T14:20:30.000Z',old:'open',new:'closed',actor_type:'agent',actor:{name:'Jo�o Pedro Vianey'}}],complete:true},last:structuredClone(first)}
}
test('confirma autoria estruturada sem exigir ledger consolidado',()=>{assert.equal(proveAnalystDirectEvidence(fixture()).ok,true)})
test('verifica separadamente as cinco notas originais',()=>{
 for(const [score,label] of [[1,'P�ssimo'],[2,'Ruim'],[3,'Neutro'],[4,'Bom'],[5,'�timo']] as const){
  const x=fixture(),sentiment=score>=4?'positive':'negative'
  x.rating.original_label=label;x.rating.sentiment=sentiment
  for(const s of [x.history.ticket.satisfaction,x.last.satisfaction]){s.rating=score;s.label=label;s.sentiment=sentiment;s.history[0].rating=score;s.history[0].sentiment=sentiment}
  assert.equal(proveAnalystDirectEvidence(x).ok,true,label)
 }
})
test('impede atendimento de outro analista',()=>{const x=fixture();x.rating.analyst_id='other';assert.equal(proveAnalystDirectEvidence(x).ok,false)})
test('texto isolado n�o substitui evento estruturado de fechamento',()=>{const x=fixture();x.history.events=[];assert.equal(proveAnalystDirectEvidence(x).ok,false)})
test('bloqueia altera��o da avalia��o entre as leituras',()=>{const x=fixture();x.last.satisfaction.rating=3;assert.equal(proveAnalystDirectEvidence(x).ok,false)})
test('migra��o mant�m cota individual independente e permite recupera��o ap�s 24 horas',()=>{
 const sql=readFileSync(new URL('../supabase/migrations/20261211180000_analyst_direct_evidence.sql',import.meta.url),'utf8')
 assert.match(sql,/x\.updated_at>now\(\)-interval ''24 hours''/)
 assert.match(sql,/when attempt_count>=3 then 1 else attempt_count\+1 end/)
 assert.doesNotMatch(sql,/daily_cap|recovery_dispatch/)
})
test('503 tempor�rio permite recupera��o, preserva parecer e reutiliza sem novo consumo',async()=>{
 const proof=proveAnalystDirectEvidence(fixture());assert.equal(proof.ok,true)
 let state:'new'|'failed'|'completed'='new',calls=0,stored='',errorCode:string|null=null
 const deps:OnDemandDependencies<string,string>={
  resolve:async()=>proof.ok?{rating:'positive',evidence:'verified'}:null,
  claim:async()=>state==='completed'?{status:'available',analysis:stored}:{status:'claimed',token:'lease-'+calls},
  generate:async()=>{calls++;if(calls===1)throw Error('professional_provider_http_503');return 'Parecer validado'},
  finish:async(_token,result)=>{stored=result;state='completed';return true},
  fail:async(_token,code)=>{errorCode=code;state='failed'},
 }
 await assert.rejects(runAnalystOnDemand(deps));assert.equal(errorCode,'professional_provider_http_503')
 assert.deepEqual(await runAnalystOnDemand(deps),{status:'available',analysis:'Parecer validado'})
 assert.deepEqual(await runAnalystOnDemand(deps),{status:'available',analysis:'Parecer validado'});assert.equal(calls,2)
})

test('ciclo reaberto preserva autor da avalia��o anterior',()=>{
 const x=fixture(),later={...x.history.messages[0],id:'2',created_at:'2026-12-11T14:23:00.000Z',author:{id:5,name:'Paulo Victor'}}
 x.people.push({id:'other',name:'Paulo Victor',team_id:'team'})
 x.history.messages.push(later);x.history.ticket.messages=[...x.history.messages];x.history.ticket.updated_at='2026-12-11T14:24:00.000Z';x.history.ticket.closed_at='2026-12-11T14:24:00.000Z'
 x.history.events.push({id:'reopen',field:'status',created_at:'2026-12-11T14:22:00.000Z',old:'closed',new:'open',actor_type:'agent',actor:{name:'Paulo Victor'}},{id:'close2',field:'status',created_at:'2026-12-11T14:24:00.000Z',old:'open',new:'closed',actor_type:'agent',actor:{name:'Paulo Victor'}})
 x.history.ticket.satisfaction.history[0]=({...x.history.ticket.satisfaction.history[0],label:'�timo'} as never)
 x.last=structuredClone(x.history.ticket)
 const proof=proveAnalystDirectEvidence(x);assert.equal(proof.ok,true);if(proof.ok){assert.equal(proof.historicalCycle,true);assert.equal(proof.owner.analyst_id,'analyst')}
 // A new unanswered survey clears the current fields, but preserves past ratings.
 const original=structuredClone(x.history.ticket.satisfaction.history[0])
 const historic={...original,label:'�timo',id:1}
 const current={rating:null,label:null,sentiment:null,rated_at:null,history:[{id:2,rating:null,rated_at:null},{id:3,rating:5,label:'�timo',sentiment:'positive',rated_at:'2026-12-11T14:23:30.000Z'},historic]}
 x.history.ticket.satisfaction=current as never;x.last.satisfaction=structuredClone(current) as never
 assert.equal(proveAnalystDirectEvidence(x).ok,true)
 const duplicate=structuredClone(x);duplicate.history.ticket.satisfaction.history.push(structuredClone(historic) as never);duplicate.last.satisfaction=structuredClone(duplicate.history.ticket.satisfaction);assert.equal(proveAnalystDirectEvidence(duplicate).ok,false)
 const changedSnapshot=structuredClone(x);changedSnapshot.last.satisfaction.history[2].rating=1;assert.equal(proveAnalystDirectEvidence(changedSnapshot).ok,false)
 const changed=structuredClone(x);changed.rating.analyst_id='other';assert.equal(proveAnalystDirectEvidence(changed).ok,false)
 const ambiguous=structuredClone(x);ambiguous.history.events.find(e=>e.id==='reopen')!.new='not_a_real_status';assert.equal(proveAnalystDirectEvidence(ambiguous).ok,false)
 x.history.events=x.history.events.filter(e=>e.id!=='close');assert.equal(proveAnalystDirectEvidence(x).ok,false)
})

