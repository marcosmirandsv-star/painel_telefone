import test from 'node:test'
import assert from 'node:assert/strict'
import { matchOfficialRating, proveAuditClosure } from '../src/lib/clickdesk-reconcile-closure.ts'
const created_at='2026-11-01T12:00:00Z',closed_at='2026-11-01T12:10:00Z',rated_at='2026-11-01T12:11:00Z'
const vote={rated_at,rating:5,sentiment:'positive'}
const ticket={created_at,closed_at,status:'closed',satisfaction:{...vote,history:[vote]}}
const close={id:'1',field:'status',old:'Aberto',new:'Resolvido',created_at:closed_at,actor_type:'user',actor:'Analista'}
test('explicit human closure',()=>assert.equal(proveAuditClosure(ticket,[close],true).kind,'human_candidate'))
test('explicit AI closure synthetic contract',()=>assert.equal(proveAuditClosure(ticket,[{...close,actor_type:'ai',actor:'IA'}],true).kind,'ai'))
test('unknown automatic actor remains inconclusive',()=>assert.equal(proveAuditClosure(ticket,[{...close,actor_type:'unknown'}],true).verified,false))
test('multiple votes remain blocked',()=>assert.equal(proveAuditClosure({...ticket,satisfaction:{...vote,history:[vote,vote]}},[close],true).verified,false))
test('missing rating remains blocked',()=>assert.equal(proveAuditClosure({...ticket,satisfaction:{rated_at,history:[{rated_at}]}},[close],true).verified,false))
test('incomplete history remains blocked',()=>assert.equal(proveAuditClosure(ticket,[close],false).verified,false))
test('reopening identifies final cycle',()=>{
 const r=proveAuditClosure(ticket,[{...close,id:'2',created_at:'2026-11-01T12:02:00Z'},{...close,id:'3',old:'Resolvido',new:'Aberto',created_at:'2026-11-01T12:05:00Z'},close],true)
 assert.equal(r.verified,true)
 if(r.verified)assert.equal(r.reopeningCount,1)
})
test('official vote must match exact time and label, with reassessment ambiguous',()=>{
 const official=[{rated_at,original_label:'Ótimo'}]
 assert.equal(matchOfficialRating({...vote,label:'Ótimo'},official),true)
 assert.equal(matchOfficialRating(vote,official),false)
 assert.equal(matchOfficialRating({...vote,label:'Ruim'},official),false)
 assert.equal(matchOfficialRating({...vote,rated_at:'2026-11-01T12:12:00Z'},official),false)
 assert.equal(matchOfficialRating(vote,[...official,{rated_at:'2026-11-01T12:12:00Z',original_label:'Ruim'}]),false)
})
