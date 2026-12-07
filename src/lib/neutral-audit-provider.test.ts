import {test} from 'node:test'
import assert from 'node:assert/strict'
import {requestNeutralAuditModel} from './neutral-audit-provider'

test('recovers one transient provider failure',async()=>{
 let calls=0
 const response=await requestNeutralAuditModel('https://example.invalid','key','{}',async()=>{calls++;return new Response('{}',{status:calls===1?503:200})})
 assert.equal(response.status,200)
 assert.equal(calls,2)
})
test('never retries authentication errors or repeated outages',async()=>{
 for(const statuses of [[401],[503,503]]){
  let calls=0
  await assert.rejects(requestNeutralAuditModel('https://example.invalid','key','{}',async()=>new Response('',{status:statuses[calls++]})),/provider_http_/)
  assert.equal(calls,statuses.length)
 }
})

test('does not call provider after deadline',async()=>{
 let calls=0
 await assert.rejects(requestNeutralAuditModel('https://example.invalid','key','{}',async()=>{calls++;return new Response('{}')},Date.now()-1),/provider_unavailable/)
 assert.equal(calls,0)
})
test('does not replay transport failures or rate limits',async()=>{
 let calls=0
 await assert.rejects(requestNeutralAuditModel('https://example.invalid','key','{}',async()=>{calls++;throw new TypeError('network failure')}),/provider_unavailable/)
 assert.equal(calls,1)
 calls=0
 await assert.rejects(requestNeutralAuditModel('https://example.invalid','key','{}',async()=>{calls++;return new Response('',{status:429})}),/provider_http_429/)
 assert.equal(calls,1)
})
test('does not retry when Retry-After exceeds allowed delay',async()=>{
 let calls=0
 await assert.rejects(requestNeutralAuditModel('https://example.invalid','key','{}',async()=>{calls++;return new Response('',{status:503,headers:{'Retry-After':'60'}})}),/provider_http_503/)
 assert.equal(calls,1)
})
