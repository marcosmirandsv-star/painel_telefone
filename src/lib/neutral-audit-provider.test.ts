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
